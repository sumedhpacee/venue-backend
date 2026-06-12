import { sql } from "../config/db.js";
import { createGroupConversation } from "./chat.service.js";

const DEFAULT_AVATAR_COLOR = "#6366f1";

const resolveSportId = async (sportName) => {
  if (!sportName) return null;
  const rows = await sql`SELECT id FROM sports WHERE name = ${sportName} LIMIT 1`;
  return rows[0]?.id ?? null;
};

/**
 * True if userA and userB have a Discover connection (either ordering).
 */
export const areConnected = async (userA, userB) => {
  const rows = await sql`
    SELECT 1 FROM player_connections
    WHERE (user1_id = ${userA}::uuid AND user2_id = ${userB}::uuid)
       OR (user1_id = ${userB}::uuid AND user2_id = ${userA}::uuid)
    LIMIT 1
  `;
  return rows.length > 0;
};

/**
 * Create a group. Creator becomes admin member; a linked group chat is created.
 */
export const createGroup = async ({ creatorId, name, sportName, description, avatarColor }) => {
  const sportId = await resolveSportId(sportName);
  const color = avatarColor || DEFAULT_AVATAR_COLOR;

  const groupRows = await sql`
    INSERT INTO groups (name, description, creator_id, sport_id)
    VALUES (${name}, ${description ?? null}, ${creatorId}::uuid, ${sportId})
    RETURNING id, name, description
  `;
  const group = groupRows[0];

  await sql`
    INSERT INTO group_members (group_id, user_id, role)
    VALUES (${group.id}::uuid, ${creatorId}::uuid, 'admin')
    ON CONFLICT DO NOTHING
  `;

  const conversationId = await createGroupConversation(name, color, creatorId, [], group.id);

  return {
    id: group.id,
    name: group.name,
    description: group.description,
    sportName: sportName || null,
    memberCount: 1,
    role: "admin",
    avatarColor: color,
    conversationId,
  };
};

/**
 * List squads the user belongs to, with member count, role, color, and linked chat.
 */
export const getMyGroups = async (userId) => {
  const rows = await sql`
    SELECT
      g.id,
      g.name,
      g.description,
      s.name AS sport_name,
      gm.role AS my_role,
      (SELECT COUNT(*)::int FROM group_members WHERE group_id = g.id) AS member_count,
      conv.id AS conversation_id,
      conv.avatar_color
    FROM groups g
    JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ${userId}::uuid
    LEFT JOIN sports s ON s.id = g.sport_id
    LEFT JOIN LATERAL (
      SELECT id, avatar_color FROM conversations
      WHERE group_id = g.id ORDER BY created_at ASC LIMIT 1
    ) conv ON true
    ORDER BY g.created_at DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description || null,
    sportName: r.sport_name || null,
    memberCount: r.member_count,
    role: r.my_role,
    avatarColor: r.avatar_color || DEFAULT_AVATAR_COLOR,
    conversationId: r.conversation_id || null,
  }));
};

/**
 * Add `targetId` to `groupId` on behalf of `requesterId`.
 * Throws coded errors; returns { alreadyMember } or { added, group }.
 */
export const addMemberToGroup = async (groupId, requesterId, targetId) => {
  const groupRows =
    await sql`SELECT id, name, max_members FROM groups WHERE id = ${groupId}::uuid LIMIT 1`;
  if (groupRows.length === 0) throw new Error("GROUP_NOT_FOUND");
  const group = groupRows[0];

  if (targetId === requesterId) throw new Error("CANNOT_ADD_SELF");

  const requesterMember = await sql`
    SELECT 1 FROM group_members WHERE group_id = ${groupId}::uuid AND user_id = ${requesterId}::uuid LIMIT 1
  `;
  if (requesterMember.length === 0) throw new Error("NOT_A_MEMBER");

  const targetUser = await sql`SELECT 1 FROM users WHERE id = ${targetId}::uuid LIMIT 1`;
  if (targetUser.length === 0) throw new Error("USER_NOT_FOUND");

  const connected = await areConnected(requesterId, targetId);
  if (!connected) throw new Error("NOT_CONNECTED");

  const existing = await sql`
    SELECT 1 FROM group_members WHERE group_id = ${groupId}::uuid AND user_id = ${targetId}::uuid LIMIT 1
  `;
  if (existing.length > 0) {
    return { alreadyMember: true };
  }

  const countRows =
    await sql`SELECT COUNT(*)::int AS cnt FROM group_members WHERE group_id = ${groupId}::uuid`;
  if (countRows[0].cnt >= group.max_members) throw new Error("GROUP_FULL");

  await sql`
    INSERT INTO group_members (group_id, user_id, role)
    VALUES (${groupId}::uuid, ${targetId}::uuid, 'member')
    ON CONFLICT DO NOTHING
  `;

  // Add to the linked group conversation (if any).
  const convRows = await sql`
    SELECT id FROM conversations WHERE group_id = ${groupId}::uuid ORDER BY created_at ASC LIMIT 1
  `;
  let conversationId = null;
  if (convRows[0]) {
    conversationId = convRows[0].id;
    await sql`
      INSERT INTO conversation_participants (conversation_id, user_id)
      VALUES (${conversationId}::uuid, ${targetId}::uuid)
      ON CONFLICT DO NOTHING
    `;
  }

  return {
    added: true,
    group: { id: group.id, name: group.name, memberCount: countRows[0].cnt + 1, conversationId },
  };
};

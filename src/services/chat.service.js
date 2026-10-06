import { sql } from "../config/db.js";

export const findDmConversation = async (userIdA, userIdB) => {
  const result = await sql`
    SELECT c.id FROM conversations c
    JOIN conversation_participants cp1
      ON cp1.conversation_id = c.id AND cp1.user_id = ${userIdA}::uuid
    JOIN conversation_participants cp2
      ON cp2.conversation_id = c.id AND cp2.user_id = ${userIdB}::uuid
    WHERE c.type = 'dm'
    LIMIT 1
  `;
  return result[0]?.id || null;
};

export const createDmConversation = async (userIdA, userIdB) => {
  // Canonical pair order (smaller UUID first) — matches the migration's
  // LEAST/GREATEST backfill and the same [a, b].sort() convention already
  // used for player_connections in discover.service.js's createConnection.
  const [u1, u2] = [userIdA, userIdB].sort();
  const result = await sql`
    WITH new_conv AS (
      INSERT INTO conversations (type, dm_user1_id, dm_user2_id)
      VALUES ('dm', ${u1}::uuid, ${u2}::uuid)
      RETURNING id
    ),
    inserted AS (
      INSERT INTO conversation_participants (conversation_id, user_id)
      SELECT id, ${userIdA}::uuid FROM new_conv
      UNION ALL
      SELECT id, ${userIdB}::uuid FROM new_conv
    )
    SELECT id FROM new_conv
  `;
  return result[0].id;
};

export const getOrCreateDmConversation = async (userIdA, userIdB) => {
  const existing = await findDmConversation(userIdA, userIdB);
  if (existing) return existing;
  try {
    return await createDmConversation(userIdA, userIdB);
  } catch (err) {
    if (err.code === "23505") {
      // Lost the race — a concurrent call for the same pair (e.g. both users
      // tapping "Message" on their own match overlay at once) created it
      // first. Fetch and return the one that won, rather than surfacing a
      // raw constraint-violation error to the client.
      const nowExisting = await findDmConversation(userIdA, userIdB);
      if (nowExisting) return nowExisting;
    }
    throw err;
  }
};

export const isConversationParticipant = async (conversationId, userId) => {
  const result = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${userId}::uuid
    LIMIT 1
  `;
  return result.length > 0;
};

export const getConversationParticipantIds = async (conversationId) => {
  const result = await sql`
    SELECT user_id FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid
  `;
  return result.map((r) => r.user_id);
};

// Verifies sender is a participant, saves the message, and returns the message
// + all participant IDs — all in one round-trip.
// Returns null if the sender is not a participant of the conversation.
export const saveMessageIfParticipant = async (conversationId, senderId, content) => {
  const rows = await sql`
    WITH participant_check AS (
      SELECT 1 FROM conversation_participants
      WHERE conversation_id = ${conversationId}::uuid
        AND user_id         = ${senderId}::uuid
    ),
    new_message AS (
      INSERT INTO messages (conversation_id, sender_id, content)
      SELECT ${conversationId}::uuid, ${senderId}::uuid, ${content}
      WHERE EXISTS (SELECT 1 FROM participant_check)
      RETURNING *
    )
    SELECT
      m.id,
      m.conversation_id,
      m.sender_id,
      m.content,
      m.created_at,
      cp.user_id AS participant_id,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS sender_name,
      u.photo_url AS sender_photo
    FROM new_message m
    CROSS JOIN conversation_participants cp
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE cp.conversation_id = ${conversationId}::uuid
  `;

  if (rows.length === 0) return null;

  const first = rows[0];
  return {
    message: {
      id: first.id,
      conversationId: first.conversation_id,
      senderId: first.sender_id,
      content: first.content,
      createdAt: first.created_at,
      senderName: first.sender_name,
      senderPhoto: first.sender_photo,
    },
    participantIds: rows.map((r) => r.participant_id),
  };
};

export const getConversationMessages = async (conversationId, limit = 50, before = null) => {
  const rows = before
    ? await sql`
        SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
               COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS sender_name,
               u.photo_url AS sender_photo
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        LEFT JOIN profiles p ON p.user_id = m.sender_id
        WHERE m.conversation_id = ${conversationId}::uuid
          AND m.created_at < ${before}::timestamptz
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      `
    : await sql`
        SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
               COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS sender_name,
               u.photo_url AS sender_photo
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        LEFT JOIN profiles p ON p.user_id = m.sender_id
        WHERE m.conversation_id = ${conversationId}::uuid
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      `;

  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    content: r.content,
    createdAt: r.created_at,
    senderName: r.sender_name,
    senderPhoto: r.sender_photo,
  }));
};

// ─── Group conversation ───────────────────────────────────────────────────────
//
// Group conversations are no longer created via the public chat API. They are
// produced in two flavours by other services:
//
//   1. Match-bound chats — created inline (CTE) inside matches.service.js's
//      createMatch, linked via conversations.match_id. The inline CTE is
//      required there for atomicity with the match insert.
//
//   2. Squad-bound chats — created via this helper from groups.service.js,
//      linked via conversations.group_id.
//
// Pass either `groupId` (for squad chats) or leave it null. Match chats do not
// use this helper; they go through the CTE in matches.service.js.

export const createGroupConversation = async (
  name,
  avatarColor,
  creatorId,
  participantIds,
  groupId = null,
) => {
  const allParticipants = [...new Set([creatorId, ...participantIds])];

  // Try with created_by (migration 012). Fall back without it if column doesn't exist.
  try {
    const rows = await sql`
      WITH new_conv AS (
        INSERT INTO conversations (type, name, avatar_color, group_id, created_by)
        VALUES ('group', ${name}, ${avatarColor}, ${groupId}, ${creatorId}::uuid)
        RETURNING id
      ),
      inserted AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT new_conv.id, unnest(${allParticipants}::uuid[])
        FROM new_conv
      )
      SELECT id FROM new_conv
    `;
    return rows[0].id;
  } catch (err) {
    // pg 42703 = column does not exist — retry without created_by
    if (err.code === "42703" || err.message?.includes(`column "created_by" does not exist`)) {
      const rows = await sql`
        WITH new_conv AS (
          INSERT INTO conversations (type, name, avatar_color, group_id)
          VALUES ('group', ${name}, ${avatarColor}, ${groupId})
          RETURNING id
        ),
        inserted AS (
          INSERT INTO conversation_participants (conversation_id, user_id)
          SELECT new_conv.id, unnest(${allParticipants}::uuid[])
          FROM new_conv
        )
        SELECT id FROM new_conv
      `;
      return rows[0].id;
    }
    throw err;
  }
};

// ─── Send message (REST fallback) ─────────────────────────────────────────────

export const sendMessage = async (conversationId, senderId, content) => {
  return saveMessageIfParticipant(conversationId, senderId, content.trim());
};

// ─── Mark conversation as read ────────────────────────────────────────────────

export const markConversationRead = async (conversationId, userId) => {
  await sql`
    INSERT INTO read_receipts (conversation_id, user_id, last_read_at)
    VALUES (${conversationId}::uuid, ${userId}::uuid, NOW())
    ON CONFLICT (conversation_id, user_id)
    DO UPDATE SET last_read_at = NOW()
  `;
};

// ─── Connection search (DM / new message — connections only) ─────────────────

export const searchConnections = async (userId, query = "", limit = 50) => {
  const pattern = `%${query}%`;

  // If no search query, return all connections; otherwise filter by name/email
  const rows = query.trim()
    ? await sql`
        SELECT
          u.id,
          u.email,
          u.photo_url,
          COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS display_name,
          p.city
        FROM player_connections c
        JOIN users u ON u.id = CASE
          WHEN c.user1_id = ${userId}::uuid THEN c.user2_id
          ELSE c.user1_id
        END
        LEFT JOIN profiles p ON p.user_id = u.id
        WHERE (c.user1_id = ${userId}::uuid OR c.user2_id = ${userId}::uuid)
          AND (
            TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) ILIKE ${pattern}
            OR u.display_name ILIKE ${pattern}
            OR u.email ILIKE ${pattern}
          )
        ORDER BY COALESCE(p.first_name, u.display_name) ASC
        LIMIT ${limit}
      `
    : await sql`
        SELECT
          u.id,
          u.email,
          u.photo_url,
          COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS display_name,
          p.city
        FROM player_connections c
        JOIN users u ON u.id = CASE
          WHEN c.user1_id = ${userId}::uuid THEN c.user2_id
          ELSE c.user1_id
        END
        LEFT JOIN profiles p ON p.user_id = u.id
        WHERE (c.user1_id = ${userId}::uuid OR c.user2_id = ${userId}::uuid)
        ORDER BY COALESCE(p.first_name, u.display_name) ASC
        LIMIT ${limit}
      `;

  return rows.map((r) => ({
    id: r.id,
    displayName: r.display_name,
    photoUrl: r.photo_url,
    email: r.email,
    city: r.city || null,
  }));
};

// ─── Enhanced getUserConversations with unread counts + group metadata ────────

export const getUserConversationsEnhanced = async (userId) => {
  const rows = await sql`
    SELECT
      c.id,
      c.type,
      c.name           AS group_name,
      c.avatar_color,
      c.match_id,
      c.created_at,
      other_u.id           AS other_user_id,
      COALESCE(NULLIF(TRIM(COALESCE(other_p.first_name, '') || ' ' || COALESCE(other_p.last_name, '')), ''), other_u.display_name) AS other_user_name,
      other_u.photo_url    AS other_user_photo,
      last_msg.content     AS last_message,
      last_msg.sender_name AS last_message_sender,
      last_msg.created_at  AS last_message_at,
      member_count.cnt     AS member_count,
      COALESCE(unread.cnt, 0)::int AS unread_count
    FROM conversations c
    JOIN conversation_participants cp
      ON cp.conversation_id = c.id AND cp.user_id = ${userId}::uuid
    LEFT JOIN conversation_participants other_cp
      ON other_cp.conversation_id = c.id AND other_cp.user_id != ${userId}::uuid
        AND c.type = 'dm'
    LEFT JOIN users other_u ON other_u.id = other_cp.user_id
    LEFT JOIN profiles other_p ON other_p.user_id = other_u.id
    LEFT JOIN LATERAL (
      SELECT m.content, m.created_at,
             COALESCE(NULLIF(TRIM(COALESCE(sp.first_name, '') || ' ' || COALESCE(sp.last_name, '')), ''), su.display_name) AS sender_name
      FROM messages m
      JOIN users su ON su.id = m.sender_id
      LEFT JOIN profiles sp ON sp.user_id = m.sender_id
      WHERE m.conversation_id = c.id
      ORDER BY m.created_at DESC
      LIMIT 1
    ) last_msg ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS cnt
      FROM conversation_participants
      WHERE conversation_id = c.id
    ) member_count ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(m.id)::int AS cnt
      FROM messages m
      LEFT JOIN read_receipts rr
        ON rr.conversation_id = c.id AND rr.user_id = ${userId}::uuid
      WHERE m.conversation_id = c.id
        AND m.sender_id != ${userId}::uuid
        AND (rr.last_read_at IS NULL OR m.created_at > rr.last_read_at)
    ) unread ON true
    ORDER BY COALESCE(last_msg.created_at, c.created_at) DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.group_name || null,
    avatarColor: r.avatar_color || "#6366f1",
    matchId: r.match_id || null,
    createdAt: r.created_at,
    otherUser: r.other_user_id
      ? { id: r.other_user_id, displayName: r.other_user_name, photoUrl: r.other_user_photo }
      : null,
    lastMessage: r.last_message || null,
    lastMessageSender: r.last_message_sender || null,
    lastMessageAt: r.last_message_at || null,
    memberCount: r.member_count || 1,
    unreadCount: r.unread_count || 0,
  }));
};

/**
 * Search the caller's conversations by name (DM partner name or group/match name),
 * newest-activity first, paginated. Bounded to the caller's conversations by the
 * participant join, so it stays fast even for users with very many conversations.
 * Returns the same shape as getUserConversationsEnhanced.
 */
export const searchUserConversations = async (userId, q, limit = 20, offset = 0) => {
  // Escape ILIKE wildcards so a query like "100%" matches literally (default
  // ESCAPE is backslash). Keeps search predictable.
  const term = q.replace(/[\\%_]/g, "\\$&");
  const rows = await sql`
    WITH matched AS (
      SELECT
        c.id, c.type, c.name AS group_name, c.avatar_color, c.match_id, c.created_at,
        other_u.id        AS other_user_id,
        COALESCE(NULLIF(TRIM(COALESCE(other_p.first_name, '') || ' ' || COALESCE(other_p.last_name, '')), ''), other_u.display_name) AS other_user_name,
        other_u.photo_url AS other_user_photo
      FROM conversations c
      JOIN conversation_participants cp
        ON cp.conversation_id = c.id AND cp.user_id = ${userId}::uuid
      LEFT JOIN conversation_participants other_cp
        ON other_cp.conversation_id = c.id AND other_cp.user_id != ${userId}::uuid AND c.type = 'dm'
      LEFT JOIN users other_u ON other_u.id = other_cp.user_id
      LEFT JOIN profiles other_p ON other_p.user_id = other_u.id
      WHERE
        c.name ILIKE '%' || ${term} || '%'
        OR (
          c.type = 'dm'
          AND COALESCE(NULLIF(TRIM(COALESCE(other_p.first_name, '') || ' ' || COALESCE(other_p.last_name, '')), ''), other_u.display_name)
              ILIKE '%' || ${term} || '%'
        )
    ),
    page AS (
      -- Order + paginate first (only the last-message lookup is needed for ordering),
      -- so the heavier per-row enrichment below runs only for the returned page.
      -- The id tiebreaker makes OFFSET pagination deterministic across pages.
      SELECT
        m.*,
        last_msg.content     AS last_message,
        last_msg.created_at  AS last_message_at,
        last_msg.sender_name AS last_message_sender
      FROM matched m
      LEFT JOIN LATERAL (
        SELECT msg.content, msg.created_at,
               COALESCE(NULLIF(TRIM(COALESCE(sp.first_name, '') || ' ' || COALESCE(sp.last_name, '')), ''), su.display_name) AS sender_name
        FROM messages msg
        JOIN users su ON su.id = msg.sender_id
        LEFT JOIN profiles sp ON sp.user_id = msg.sender_id
        WHERE msg.conversation_id = m.id
        ORDER BY msg.created_at DESC
        LIMIT 1
      ) last_msg ON true
      ORDER BY last_msg.created_at DESC NULLS LAST, m.id
      LIMIT ${limit + 1} OFFSET ${offset}
    )
    SELECT
      page.id, page.type, page.group_name, page.avatar_color, page.match_id, page.created_at,
      page.other_user_id, page.other_user_name, page.other_user_photo,
      page.last_message, page.last_message_at, page.last_message_sender,
      member_count.cnt AS member_count,
      COALESCE(unread.cnt, 0)::int AS unread_count
    FROM page
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::int AS cnt FROM conversation_participants WHERE conversation_id = page.id
    ) member_count ON true
    LEFT JOIN LATERAL (
      SELECT COUNT(msg.id)::int AS cnt
      FROM messages msg
      LEFT JOIN read_receipts rr ON rr.conversation_id = page.id AND rr.user_id = ${userId}::uuid
      WHERE msg.conversation_id = page.id
        AND msg.sender_id != ${userId}::uuid
        AND (rr.last_read_at IS NULL OR msg.created_at > rr.last_read_at)
    ) unread ON true
    ORDER BY page.last_message_at DESC NULLS LAST, page.id
  `;

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    conversations: page.map((r) => ({
      id: r.id,
      type: r.type,
      name: r.group_name || null,
      avatarColor: r.avatar_color || "#6366f1",
      matchId: r.match_id || null,
      createdAt: r.created_at,
      otherUser: r.other_user_id
        ? { id: r.other_user_id, displayName: r.other_user_name, photoUrl: r.other_user_photo }
        : null,
      lastMessage: r.last_message || null,
      lastMessageSender: r.last_message_sender || null,
      lastMessageAt: r.last_message_at || null,
      memberCount: r.member_count || 1,
      unreadCount: r.unread_count || 0,
    })),
    hasMore,
  };
};

// ─── Get conversation details + participants ──────────────────────────────────

export const getConversationDetails = async (conversationId, requesterId) => {
  // Verify requester is a participant
  const check = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${requesterId}::uuid
    LIMIT 1
  `;
  if (check.length === 0) throw new Error("NOT_A_PARTICIPANT");

  // Conversation metadata.
  // Try to read created_by (added in migration 012). If the column doesn't
  // exist yet (migration hasn't run), fall back to a query without it.
  let conv;
  try {
    const rows = await sql`
      SELECT c.id, c.type, c.name, c.avatar_color, c.match_id, c.created_at,
             c.created_by
      FROM conversations c
      WHERE c.id = ${conversationId}::uuid
      LIMIT 1
    `;
    if (rows.length === 0) throw new Error("CONVERSATION_NOT_FOUND");
    conv = rows[0];
  } catch (err) {
    // Column does not exist yet — retry without it
    if (err.message?.includes("created_by") || err.code === "42703") {
      const rows = await sql`
        SELECT c.id, c.type, c.name, c.avatar_color, c.match_id, c.created_at
        FROM conversations c
        WHERE c.id = ${conversationId}::uuid
        LIMIT 1
      `;
      if (rows.length === 0) throw new Error("CONVERSATION_NOT_FOUND", { cause: err });
      conv = { ...rows[0], created_by: null };
    } else {
      throw err;
    }
  }

  // Participants with profile info
  const participantRows = await sql`
    SELECT
      u.id,
      u.photo_url,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS display_name,
      p.skill_level,
      p.city,
      cp.joined_at
    FROM conversation_participants cp
    JOIN users u ON u.id = cp.user_id
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE cp.conversation_id = ${conversationId}::uuid
    ORDER BY cp.joined_at ASC
  `;

  return {
    id: conv.id,
    type: conv.type,
    name: conv.name || null,
    avatarColor: conv.avatar_color || "#6366f1",
    matchId: conv.match_id || null,
    createdAt: conv.created_at,
    createdBy: conv.created_by || null,
    participants: participantRows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      photoUrl: r.photo_url,
      skillLevel: r.skill_level || null,
      city: r.city || null,
      joinedAt: r.joined_at,
    })),
  };
};

// ─── Update group conversation (name / avatar color) ─────────────────────────

export const updateConversation = async (conversationId, requesterId, { name, avatarColor }) => {
  // Verify it's a group and requester is a participant.
  // Try to read created_by (migration 012). If the column doesn't exist yet,
  // fall back gracefully — the inner CONVERSATION_NOT_FOUND / NOT_GROUP_CONVERSATION
  // errors are re-thrown directly so they reach the controller unchanged.
  let creator;

  try {
    const convRows = await sql`
      SELECT id, type, created_by FROM conversations
      WHERE id = ${conversationId}::uuid LIMIT 1
    `;
    if (convRows.length === 0) throw new Error("CONVERSATION_NOT_FOUND");
    const convType = convRows[0].type;
    if (convType !== "group") throw new Error("NOT_GROUP_CONVERSATION");
    creator = convRows[0].created_by ?? null;
  } catch (err) {
    // Re-throw our own named errors immediately — don't confuse them with pg errors
    if (err.message === "CONVERSATION_NOT_FOUND" || err.message === "NOT_GROUP_CONVERSATION") {
      throw err;
    }
    // pg error 42703 = column does not exist (created_by not migrated yet)
    if (err.code === "42703" || err.message?.includes(`column "created_by" does not exist`)) {
      const convRows = await sql`
        SELECT id, type FROM conversations
        WHERE id = ${conversationId}::uuid LIMIT 1
      `;
      if (convRows.length === 0) throw new Error("CONVERSATION_NOT_FOUND", { cause: err });
      if (convRows[0].type !== "group") throw new Error("NOT_GROUP_CONVERSATION", { cause: err });
      creator = null; // column not migrated yet — allow any participant to edit
    } else {
      throw err;
    }
  }

  // Verify requester is actually in the conversation
  const participantCheck = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${requesterId}::uuid
    LIMIT 1
  `;
  if (participantCheck.length === 0) throw new Error("NOT_A_PARTICIPANT");

  // Enforce creator-only when we know who the creator is
  if (creator && creator !== requesterId) throw new Error("NOT_CREATOR");

  const rows = await sql`
    UPDATE conversations SET
      name         = COALESCE(${name ?? null}, name),
      avatar_color = COALESCE(${avatarColor ?? null}, avatar_color)
    WHERE id = ${conversationId}::uuid
    RETURNING id, name, avatar_color
  `;

  return {
    id: rows[0].id,
    name: rows[0].name,
    avatarColor: rows[0].avatar_color,
  };
};

export const addParticipantToConversation = async (conversationId, requesterId, targetUserId) => {
  // 1. Verify conversation exists and is a group
  const convRows = await sql`
    SELECT id, type FROM conversations WHERE id = ${conversationId}::uuid LIMIT 1
  `;
  if (convRows.length === 0) throw new Error("CONVERSATION_NOT_FOUND");
  if (convRows[0].type !== "group") throw new Error("NOT_GROUP_CONVERSATION");
  if (requesterId === targetUserId) throw new Error("CANNOT_ADD_SELF");

  // 2. Verify requester is a participant
  const requesterCheck = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${requesterId}::uuid
    LIMIT 1
  `;
  if (requesterCheck.length === 0) throw new Error("NOT_A_PARTICIPANT");

  // 3. Verify target user exists
  const userCheck = await sql`
    SELECT 1 FROM users WHERE id = ${targetUserId}::uuid LIMIT 1
  `;
  if (userCheck.length === 0) throw new Error("USER_NOT_FOUND");

  // 4. Check if already a participant
  const existing = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${targetUserId}::uuid
    LIMIT 1
  `;
  if (existing.length > 0) return { alreadyMember: true };

  // 5. Add participant
  await sql`
    INSERT INTO conversation_participants (conversation_id, user_id)
    VALUES (${conversationId}::uuid, ${targetUserId}::uuid)
    ON CONFLICT DO NOTHING
  `;

  return { added: true, conversationId, userId: targetUserId };
};

// ─── Remove participant / leave group ────────────────────────────────────────

/**
 * Remove a participant from a group conversation.
 *
 * Rules:
 *  - A user can always remove themselves (leave).
 *  - Only the creator can remove someone else.
 *  - The creator cannot be removed from their own group (they must delete it instead).
 *  - Cannot remove from a DM.
 */
export const removeParticipantFromConversation = async (
  conversationId,
  requesterId,
  targetUserId,
) => {
  // 1. Verify conversation exists, is a group, get creator
  let creator;
  try {
    const convRows = await sql`
      SELECT id, type, created_by FROM conversations
      WHERE id = ${conversationId}::uuid LIMIT 1
    `;
    if (convRows.length === 0) throw new Error("CONVERSATION_NOT_FOUND");
    if (convRows[0].type !== "group") throw new Error("NOT_GROUP_CONVERSATION");
    creator = convRows[0].created_by ?? null;
  } catch (err) {
    // Re-throw our own named errors — don't confuse them with pg column errors
    if (err.message === "CONVERSATION_NOT_FOUND" || err.message === "NOT_GROUP_CONVERSATION") {
      throw err;
    }
    // pg 42703 = column does not exist (created_by not migrated yet)
    if (err.code === "42703" || err.message?.includes(`column "created_by" does not exist`)) {
      const convRows = await sql`
        SELECT id, type FROM conversations
        WHERE id = ${conversationId}::uuid LIMIT 1
      `;
      if (convRows.length === 0) throw new Error("CONVERSATION_NOT_FOUND", { cause: err });
      if (convRows[0].type !== "group") throw new Error("NOT_GROUP_CONVERSATION", { cause: err });
      creator = null;
    } else {
      throw err;
    }
  }

  const isSelf = requesterId === targetUserId;

  // 2. Only creator can remove others; any participant can remove themselves.
  // For legacy groups where created_by is NULL, fall back to allowing any
  // participant to remove others (mirrors WhatsApp's "anyone can remove" for
  // groups created before admin enforcement was added).
  if (!isSelf && creator && creator !== requesterId) throw new Error("NOT_CREATOR");

  // 3. Creator cannot remove themselves via this endpoint (prevents orphaned group)
  if (isSelf && creator && creator === targetUserId) {
    throw new Error("CREATOR_CANNOT_LEAVE");
  }

  // 4. Verify requester is a participant
  const requesterCheck = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${requesterId}::uuid
    LIMIT 1
  `;
  if (requesterCheck.length === 0) throw new Error("NOT_A_PARTICIPANT");

  // 5. Verify target is a participant
  const targetCheck = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${targetUserId}::uuid
    LIMIT 1
  `;
  if (targetCheck.length === 0) throw new Error("TARGET_NOT_A_PARTICIPANT");

  // 6. Remove
  await sql`
    DELETE FROM conversation_participants
    WHERE conversation_id = ${conversationId}::uuid AND user_id = ${targetUserId}::uuid
  `;

  return { removed: true, conversationId, userId: targetUserId };
};

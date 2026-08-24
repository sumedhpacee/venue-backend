import { sql } from "../config/db.js";

/**
 * Resolve a group by ID — works for both squad groups (groups table)
 * and standalone chat groups (conversations table).
 *
 * Returns { id, name, memberCount, conversationId, isSquadGroup }
 */
const resolveGroup = async (groupId) => {
  // Try squad group first
  const squadRows = await sql`
    SELECT g.id, g.name,
      (SELECT COUNT(*)::int FROM group_members gm WHERE gm.group_id = g.id) AS member_count,
      (SELECT id FROM conversations WHERE group_id = g.id ORDER BY created_at ASC LIMIT 1) AS conversation_id
    FROM groups g WHERE g.id = ${groupId}::uuid LIMIT 1
  `;
  if (squadRows.length > 0) {
    return {
      id: squadRows[0].id,
      name: squadRows[0].name,
      memberCount: squadRows[0].member_count,
      conversationId: squadRows[0].conversation_id,
      isSquadGroup: true,
    };
  }

  // Try chat group (conversation UUID passed as groupId)
  const convRows = await sql`
    SELECT c.id, COALESCE(c.name, 'Unnamed Group') AS name,
      (SELECT COUNT(*)::int FROM conversation_participants cp WHERE cp.conversation_id = c.id) AS member_count
    FROM conversations c
    WHERE c.id = ${groupId}::uuid AND c.type = 'group'
    LIMIT 1
  `;
  if (convRows.length > 0) {
    return {
      id: convRows[0].id,        // this IS the conversationId
      name: convRows[0].name,
      memberCount: convRows[0].member_count,
      conversationId: convRows[0].id,
      isSquadGroup: false,
    };
  }

  return null;
};

/**
 * Verify requester is admin/creator of a group.
 */
const verifyGroupAdmin = async (groupId, requesterId, isSquadGroup) => {
  if (isSquadGroup) {
    const rows = await sql`
      SELECT 1 FROM group_members
      WHERE group_id = ${groupId}::uuid AND user_id = ${requesterId}::uuid AND role = 'admin'
      LIMIT 1
    `;
    return rows.length > 0;
  }

  // Chat group — check created_by on conversations
  try {
    const rows = await sql`
      SELECT 1 FROM conversations
      WHERE id = ${groupId}::uuid AND created_by = ${requesterId}::uuid
      LIMIT 1
    `;
    return rows.length > 0;
  } catch {
    // created_by column not migrated — fall back to participant check
    const rows = await sql`
      SELECT 1 FROM conversation_participants
      WHERE conversation_id = ${groupId}::uuid AND user_id = ${requesterId}::uuid
      LIMIT 1
    `;
    return rows.length > 0;
  }
};

// ─── Create merge request ─────────────────────────────────────────────────────

export const createMergeRequest = async (matchId, requesterId, groupId, message = null) => {
  // 1. Validate match
  const matchRows = await sql`
    SELECT id, creator_id, status, max_players, current_players, title, group_id
    FROM matches WHERE id = ${matchId} LIMIT 1
  `;
  if (matchRows.length === 0) throw new Error("MATCH_NOT_FOUND");
  const match = matchRows[0];

  if (match.creator_id === requesterId) throw new Error("CANNOT_MERGE_OWN_MATCH");
  if (match.status !== "open") throw new Error("MATCH_NOT_OPEN");

  // 2. Resolve the group (squad or chat)
  const group = await resolveGroup(groupId);
  if (!group) throw new Error("GROUP_NOT_FOUND");

  // Can't merge the match's own linked group
  if (match.group_id === groupId) throw new Error("GROUP_ALREADY_LINKED");

  // 3. Verify admin
  const isAdmin = await verifyGroupAdmin(groupId, requesterId, group.isSquadGroup);
  if (!isAdmin) throw new Error("NOT_GROUP_ADMIN");

  // 4. Check available slots
  const available = match.max_players - match.current_players;
  if (group.memberCount > available) throw new Error("NOT_ENOUGH_SLOTS");

  // 5. Check for duplicate request (use conversationId as the stored key)
  const conversationId = group.conversationId;
  if (conversationId) {
    const existing = await sql`
      SELECT id, status FROM match_merge_requests
      WHERE match_id = ${matchId}::uuid AND conversation_id = ${conversationId}::uuid
      LIMIT 1
    `;
    if (existing.length > 0) {
      if (existing[0].status === "accepted") throw new Error("ALREADY_MERGED");
      if (existing[0].status === "pending") throw new Error("MERGE_REQUEST_PENDING");
      // declined → delete and allow re-request
      await sql`DELETE FROM match_merge_requests WHERE id = ${existing[0].id}::uuid`;
    }
  }

  // 6. Insert — store conversationId (works for both group types) + group name
  const rows = await sql`
    INSERT INTO match_merge_requests
      (match_id, requester_id, conversation_id, group_name, message)
    VALUES
      (${matchId}::uuid, ${requesterId}::uuid,
       ${conversationId ?? null},
       ${group.name},
       ${message ?? null})
    RETURNING *
  `;

  return {
    id: rows[0].id,
    matchId: rows[0].match_id,
    requesterId: rows[0].requester_id,
    groupId,                         // original ID passed by client
    conversationId,
    groupName: group.name,
    groupMemberCount: group.memberCount,
    availableSlots: available,
    status: rows[0].status,
    message: rows[0].message,
    createdAt: rows[0].created_at,
    matchTitle: match.title,
    matchCreatorId: match.creator_id,
  };
};

// ─── List merge requests for a match ─────────────────────────────────────────

export const getMergeRequestsForMatch = async (matchId, requesterId) => {
  const matchCheck = await sql`
    SELECT id FROM matches WHERE id = ${matchId}::uuid AND creator_id = ${requesterId}::uuid LIMIT 1
  `;
  const isCreator = matchCheck.length > 0;

  const rows = await sql`
    SELECT mmr.*,
      COALESCE(mmr.group_name, 'Unknown Group') AS group_name,
      (
        SELECT COUNT(*)::int FROM conversation_participants cp
        WHERE cp.conversation_id = mmr.conversation_id
      ) AS group_member_count,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name,'') || ' ' || COALESCE(p.last_name,'')), ''), u.display_name) AS requester_name
    FROM match_merge_requests mmr
    JOIN users u ON u.id = mmr.requester_id
    LEFT JOIN profiles p ON p.user_id = mmr.requester_id
    WHERE mmr.match_id = ${matchId}::uuid
    ORDER BY mmr.created_at DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    matchId: r.match_id,
    requesterId: r.requester_id,
    requesterName: r.requester_name,
    conversationId: r.conversation_id,
    groupName: r.group_name,
    groupMemberCount: r.group_member_count,
    status: r.status,
    message: r.message,
    createdAt: r.created_at,
    canRespond: isCreator,
  }));
};

// ─── Respond to merge request ─────────────────────────────────────────────────

export const respondToMergeRequest = async (requestId, creatorId, action) => {
  if (!["accept", "decline"].includes(action)) throw new Error("INVALID_ACTION");

  const rows = await sql`
    SELECT mmr.*, m.creator_id AS match_creator_id, m.title AS match_title,
           m.current_players, m.max_players,
           mmr.group_name, mmr.conversation_id AS group_conversation_id
    FROM match_merge_requests mmr
    JOIN matches m ON m.id = mmr.match_id
    WHERE mmr.id = ${requestId}::uuid
    LIMIT 1
  `;
  if (rows.length === 0) throw new Error("REQUEST_NOT_FOUND");
  const req = rows[0];

  if (req.match_creator_id !== creatorId) throw new Error("NOT_MATCH_CREATOR");
  if (req.status !== "pending") throw new Error("REQUEST_ALREADY_HANDLED");

  const newStatus = action === "accept" ? "accepted" : "declined";

  if (action === "accept" && req.group_conversation_id) {
    // Get the group's members (from conversation_participants of the group chat)
    const memberRows = await sql`
      SELECT user_id FROM conversation_participants
      WHERE conversation_id = ${req.group_conversation_id}::uuid
        AND user_id != ${creatorId}::uuid
    `;
    const memberIds = memberRows.map((r) => r.user_id);
    const memberCount = memberIds.length;

    // Get the match's conversation for adding participants to chat
    const matchConvRows = await sql`
      SELECT id FROM conversations WHERE match_id = ${req.match_id}::uuid LIMIT 1
    `;
    const matchConvId = matchConvRows[0]?.id;

    // Atomic: guard capacity, bump current_players, update merge status, add
    // all members as accepted join requests, and add them to the match
    // conversation — in one round-trip. If a concurrent accept already used
    // up the remaining slots, current_players + memberCount <= max_players is
    // false, guarded_match returns no rows, and every dependent write below
    // no-ops instead of overfilling the match.
    const guardRows = await sql`
      WITH guarded_match AS (
        UPDATE matches
        SET current_players = current_players + ${memberCount},
            status = CASE WHEN current_players + ${memberCount} >= max_players THEN 'full' ELSE 'open' END,
            updated_at = NOW()
        WHERE id = ${req.match_id}::uuid AND current_players + ${memberCount} <= max_players
        RETURNING current_players, max_players
      ),
      update_merge AS (
        UPDATE match_merge_requests
        SET status = 'accepted', updated_at = NOW()
        WHERE id = ${requestId}::uuid AND EXISTS (SELECT 1 FROM guarded_match)
      ),
      add_join_requests AS (
        INSERT INTO match_join_requests (match_id, requester_id, status)
        SELECT ${req.match_id}::uuid, unnest(${memberIds}::uuid[]), 'accepted'
        WHERE EXISTS (SELECT 1 FROM guarded_match)
        ON CONFLICT (match_id, requester_id) DO UPDATE SET status = 'accepted', updated_at = NOW()
      ),
      add_to_chat AS (
        INSERT INTO conversation_participants (conversation_id, user_id)
        SELECT ${matchConvId}::uuid, unnest(${memberIds}::uuid[])
        WHERE ${matchConvId}::uuid IS NOT NULL AND EXISTS (SELECT 1 FROM guarded_match)
        ON CONFLICT DO NOTHING
      )
      SELECT current_players, max_players FROM guarded_match
    `;

    if (guardRows.length === 0) throw new Error("NOT_ENOUGH_SLOTS");

    return {
      status: newStatus,
      matchId: req.match_id,
      matchTitle: req.match_title,
      conversationId: req.group_conversation_id,
      groupName: req.group_name,
      requesterId: req.requester_id,
      addedMembers: memberCount,
      matchFull: guardRows[0].current_players >= guardRows[0].max_players,
    };
  }

  // Decline — just update status
  await sql`
    UPDATE match_merge_requests
    SET status = ${newStatus}, updated_at = NOW()
    WHERE id = ${requestId}::uuid
  `;

  return {
    status: newStatus,
    matchId: req.match_id,
    matchTitle: req.match_title,
    conversationId: req.group_conversation_id,
    groupName: req.group_name,
    requesterId: req.requester_id,
    addedMembers: 0,
    matchFull: false,
  };
};

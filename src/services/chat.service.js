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
  const result = await sql`
    WITH new_conv AS (
      INSERT INTO conversations (type) VALUES ('dm') RETURNING id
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
  return createDmConversation(userIdA, userIdB);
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
      cp.user_id AS participant_id
    FROM new_message m
    CROSS JOIN conversation_participants cp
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
    },
    participantIds: rows.map((r) => r.participant_id),
  };
};

export const getConversationMessages = async (conversationId, limit = 50, before = null) => {
  const rows = before
    ? await sql`
        SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
               u.display_name AS sender_name, u.photo_url AS sender_photo
        FROM messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.conversation_id = ${conversationId}::uuid
          AND m.created_at < ${before}::timestamptz
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      `
    : await sql`
        SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
               u.display_name AS sender_name, u.photo_url AS sender_photo
        FROM messages m
        JOIN users u ON u.id = m.sender_id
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

export const getUserConversations = async (userId) => {
  const rows = await sql`
    SELECT
      c.id,
      c.type,
      c.created_at,
      other_u.id        AS other_user_id,
      other_u.display_name AS other_user_name,
      other_u.photo_url AS other_user_photo,
      last_msg.content  AS last_message,
      last_msg.created_at AS last_message_at
    FROM conversations c
    JOIN conversation_participants cp
      ON cp.conversation_id = c.id AND cp.user_id = ${userId}::uuid
    LEFT JOIN conversation_participants other_cp
      ON other_cp.conversation_id = c.id AND other_cp.user_id != ${userId}
    LEFT JOIN users other_u ON other_u.id = other_cp.user_id
    LEFT JOIN LATERAL (
      SELECT content, created_at FROM messages
      WHERE conversation_id = c.id
      ORDER BY created_at DESC
      LIMIT 1
    ) last_msg ON true
    ORDER BY COALESCE(last_msg.created_at, c.created_at) DESC
  `;

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    createdAt: r.created_at,
    otherUser: r.other_user_id
      ? {
          id: r.other_user_id,
          displayName: r.other_user_name,
          photoUrl: r.other_user_photo,
        }
      : null,
    lastMessage: r.last_message || null,
    lastMessageAt: r.last_message_at || null,
  }));
};

import { sql } from "../config/db.js";
import crypto from "crypto";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Generate a cryptographically random, URL-safe 16-character token. */
const generateToken = () => crypto.randomBytes(12).toString("base64url").slice(0, 16);

/** Verify a conversation is a group and that the requester is a participant. */
const verifyGroupParticipant = async (conversationId, userId) => {
  const rows = await sql`
    SELECT c.id, c.type, c.name
    FROM conversations c
    JOIN conversation_participants cp
      ON cp.conversation_id = c.id AND cp.user_id = ${userId}::uuid
    WHERE c.id = ${conversationId}::uuid AND c.type = 'group'
    LIMIT 1
  `;
  if (rows.length === 0) throw new Error("NOT_FOUND_OR_NOT_PARTICIPANT");
  return rows[0];
};

/** Verify requester is the creator (or fall back to any participant if no created_by). */
const verifyCreator = async (conversationId, userId) => {
  try {
    const rows = await sql`
      SELECT id, created_by FROM conversations WHERE id = ${conversationId}::uuid LIMIT 1
    `;
    if (rows.length === 0) throw new Error("CONVERSATION_NOT_FOUND");
    const creator = rows[0].created_by;
    if (creator && creator !== userId) throw new Error("NOT_CREATOR");
  } catch (err) {
    if (err.message === "CONVERSATION_NOT_FOUND" || err.message === "NOT_CREATOR") throw err;
    // 42703 = created_by column doesn't exist yet — allow any participant
    if (err.code !== "42703") throw err;
  }
};

// ─── Create / get invite link ─────────────────────────────────────────────────

/**
 * Get the current active invite link for a group.
 * Returns null if none exists.
 */
export const getActiveInviteLink = async (conversationId, requesterId) => {
  await verifyGroupParticipant(conversationId, requesterId);

  const rows = await sql`
    SELECT * FROM group_invite_links
    WHERE conversation_id = ${conversationId}::uuid
      AND is_active = TRUE
      AND (expires_at IS NULL OR expires_at > NOW())
    ORDER BY created_at DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
};

/**
 * Generate a new invite link.
 * If one already exists and is active, return it instead of creating a duplicate.
 * Pass `{ expiresAt, maxUses }` to set constraints.
 */
export const createInviteLink = async (
  conversationId,
  requesterId,
  { expiresAt = null, maxUses = null } = {}
) => {
  // Verify participant + group
  const conv = await verifyGroupParticipant(conversationId, requesterId);
  // Only creator can generate (or fall back for legacy groups)
  await verifyCreator(conversationId, requesterId);

  // Return existing active link if within the same expiry/maxUses config
  const existing = await getActiveInviteLink(conversationId, requesterId);
  if (existing) return existing;

  const token = generateToken();

  const rows = await sql`
    INSERT INTO group_invite_links (conversation_id, token, created_by, expires_at, max_uses)
    VALUES (
      ${conversationId}::uuid,
      ${token},
      ${requesterId}::uuid,
      ${expiresAt ?? null},
      ${maxUses ?? null}
    )
    RETURNING *
  `;
  return rows[0];
};

/**
 * Revoke all active invite links for a group.
 * Creator only.
 */
export const revokeInviteLinks = async (conversationId, requesterId) => {
  await verifyGroupParticipant(conversationId, requesterId);
  await verifyCreator(conversationId, requesterId);

  const rows = await sql`
    UPDATE group_invite_links
    SET is_active = FALSE
    WHERE conversation_id = ${conversationId}::uuid AND is_active = TRUE
    RETURNING id
  `;
  return rows.length; // number of links revoked
};

// ─── Join via link ────────────────────────────────────────────────────────────

/**
 * Preview a group invite link (no auth required to show the join screen).
 * Returns limited group info: name, avatarColor, memberCount, creatorName.
 * Throws errors for invalid/expired/full links.
 */
export const previewInviteLink = async (token) => {
  const linkRows = await sql`
    SELECT
      l.*,
      c.name        AS group_name,
      c.avatar_color,
      c.match_id,
      (SELECT COUNT(*)::int FROM conversation_participants WHERE conversation_id = c.id) AS member_count
    FROM group_invite_links l
    JOIN conversations c ON c.id = l.conversation_id
    WHERE l.token = ${token}
    LIMIT 1
  `;

  if (linkRows.length === 0) throw new Error("INVALID_LINK");

  const link = linkRows[0];
  if (!link.is_active) throw new Error("LINK_REVOKED");
  if (link.expires_at && new Date(link.expires_at) < new Date()) throw new Error("LINK_EXPIRED");
  if (link.max_uses !== null && link.use_count >= link.max_uses) throw new Error("LINK_MAXED");

  return {
    conversationId: link.conversation_id,
    groupName: link.group_name ?? "Group",
    avatarColor: link.avatar_color ?? "#6366f1",
    isMatchGroup: !!link.match_id,
    memberCount: link.member_count,
  };
};

/**
 * Join a group via an invite token.
 * Atomically validates, increments use_count, adds participant.
 */
export const joinViaInviteLink = async (token, userId) => {
  // 1. Validate the link and get conversation info
  const linkRows = await sql`
    SELECT l.*, c.type AS conv_type
    FROM group_invite_links l
    JOIN conversations c ON c.id = l.conversation_id
    WHERE l.token = ${token}
    LIMIT 1
  `;

  if (linkRows.length === 0) throw new Error("INVALID_LINK");
  const link = linkRows[0];

  if (!link.is_active) throw new Error("LINK_REVOKED");
  if (link.expires_at && new Date(link.expires_at) < new Date()) throw new Error("LINK_EXPIRED");
  if (link.max_uses !== null && link.use_count >= link.max_uses) throw new Error("LINK_MAXED");

  // 2. Check if already a member
  const alreadyIn = await sql`
    SELECT 1 FROM conversation_participants
    WHERE conversation_id = ${link.conversation_id}::uuid AND user_id = ${userId}::uuid
    LIMIT 1
  `;
  if (alreadyIn.length > 0) {
    // Already a member — just return the conversation ID so the app can navigate
    return { conversationId: link.conversation_id, alreadyMember: true };
  }

  // 3. Atomically add participant + increment use_count
  await sql`
    WITH add_member AS (
      INSERT INTO conversation_participants (conversation_id, user_id)
      VALUES (${link.conversation_id}::uuid, ${userId}::uuid)
      ON CONFLICT DO NOTHING
    )
    UPDATE group_invite_links
    SET use_count = use_count + 1
    WHERE id = ${link.id}::uuid
  `;

  return { conversationId: link.conversation_id, alreadyMember: false };
};

// ─── Format helper ─────────────────────────────────────────────────────────────

export const formatInviteLink = (row) => ({
  id: row.id,
  conversationId: row.conversation_id,
  token: row.token,
  isActive: row.is_active,
  expiresAt: row.expires_at ?? null,
  maxUses: row.max_uses ?? null,
  useCount: row.use_count,
  createdAt: row.created_at,
});

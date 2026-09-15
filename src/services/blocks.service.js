import { sql } from "../config/db.js";

/**
 * Minimal safety foundation for P2P (Phase P11.2) — see migration
 * 035_user_blocks.sql's own header for what this deliberately is NOT
 * (a full moderation/report system).
 */

/** Does `userId` exist at all? Used to give a clean USER_NOT_FOUND rather than an FK violation. */
const userExists = async (userId) => {
  const rows = await sql`SELECT 1 FROM users WHERE id = ${userId} LIMIT 1`;
  return rows.length > 0;
};

/** True if EITHER user has blocked the other — the check every Play Call mutation must pass. */
export const isBlockedEitherDirection = async (userIdA, userIdB) => {
  const rows = await sql`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ${userIdA} AND blocked_id = ${userIdB})
       OR (blocker_id = ${userIdB} AND blocked_id = ${userIdA})
    LIMIT 1
  `;
  return rows.length > 0;
};

/**
 * Block a user. Idempotent (ON CONFLICT DO NOTHING — blocking twice is a
 * no-op, not an error). Also resolves any pending Play Calls between the
 * pair in one pass, in the same direction-aware way documented in the
 * final report:
 *   - blocker's own OUTGOING pending call to the now-blocked user -> withdrawn
 *     (blocking makes continuing to reach them moot — same as the blocker
 *     withdrawing it themselves).
 *   - an INCOMING pending call FROM the now-blocked user -> declined
 *     (the blocker doesn't want it — same as an explicit decline).
 * Neither write touches accepted/declined/withdrawn/expired rows — history
 * is never rewritten, only rows still actually `pending` are affected.
 */
export const createBlock = async (blockerId, blockedId) => {
  if (blockerId === blockedId) throw new Error("SELF_BLOCK");
  if (!(await userExists(blockedId))) throw new Error("USER_NOT_FOUND");

  await sql`
    INSERT INTO user_blocks (blocker_id, blocked_id)
    VALUES (${blockerId}, ${blockedId})
    ON CONFLICT (blocker_id, blocked_id) DO NOTHING
  `;

  await sql.transaction([
    sql`
      UPDATE play_calls
      SET status = 'withdrawn', withdrawn_at = NOW(), updated_at = NOW()
      WHERE sender_id = ${blockerId} AND recipient_id = ${blockedId} AND status = 'pending'
    `,
    sql`
      UPDATE play_calls
      SET status = 'declined', declined_at = NOW(), updated_at = NOW()
      WHERE sender_id = ${blockedId} AND recipient_id = ${blockerId} AND status = 'pending'
    `,
  ]);

  return { blockerId, blockedId, blocked: true };
};

/** Unblock — does not resurrect any Play Call that was auto-resolved while blocked (by design; see final report). */
export const removeBlock = async (blockerId, blockedId) => {
  await sql`DELETE FROM user_blocks WHERE blocker_id = ${blockerId} AND blocked_id = ${blockedId}`;
  return { blockerId, blockedId, blocked: false };
};

/** Both-directions status, for the mobile client to render the right block/unblock affordance. */
export const getBlockStatus = async (userId, otherUserId) => {
  if (!(await userExists(otherUserId))) throw new Error("USER_NOT_FOUND");

  const rows = await sql`
    SELECT blocker_id, blocked_id FROM user_blocks
    WHERE (blocker_id = ${userId} AND blocked_id = ${otherUserId})
       OR (blocker_id = ${otherUserId} AND blocked_id = ${userId})
  `;
  return {
    blockedByMe: rows.some((r) => r.blocker_id === userId),
    blockedMe: rows.some((r) => r.blocker_id === otherUserId),
  };
};

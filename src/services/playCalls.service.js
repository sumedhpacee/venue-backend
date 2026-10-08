import { sql } from "../config/db.js";
import { getOrCreateDmConversation } from "./chat.service.js";
import { getPublicProfile } from "./profile.services.js";
import { isBlockedEitherDirection } from "./blocks.service.js";
import { notifyUser } from "../utils/notify.js";
import { updateActionStatusByReference } from "./notifications.service.js";
import { RATING_FORMATS } from "../utils/competitiveRating.js";

// 24 hours, locked decision (P11.2). No scheduler exists in this codebase
// (confirmed absent in the P11.1 audit — expireOldMatches has the exact
// same "documented but never wired to a cron" precedent) — expiration here
// is entirely LAZY: every read/write path below re-checks and, where it
// persists a transition, uses a guarded UPDATE (WHERE status = 'pending'
// AND expires_at <= NOW()) so a concurrent accept/decline can never race
// past an expiry that's already effectively happened.
const PLAY_CALL_TTL_MS = 24 * 60 * 60 * 1000;

// ─── Small internal helpers ─────────────────────────────────────────────

const userHasSport = async (userId, sportId) => {
  const rows = await sql`
    SELECT 1 FROM user_sports WHERE user_id = ${userId} AND sport_id = ${sportId} LIMIT 1
  `;
  return rows.length > 0;
};

const sportExists = async (sportId) => {
  const rows = await sql`SELECT name FROM sports WHERE id = ${sportId} LIMIT 1`;
  return rows[0]?.name ?? null;
};

const userExists = async (userId) => {
  const rows = await sql`SELECT 1 FROM users WHERE id = ${userId} LIMIT 1`;
  return rows.length > 0;
};

/**
 * "Completed enough profile for normal app usage" — no dedicated
 * onboarding-gate concept exists anywhere else in this backend (confirmed
 * in the P11.1 audit: no route gates on users.onboarding_step today), so
 * this reuses the exact same signal Discover's own player-listing query
 * already treats as "onboarded enough to appear" (p.first_name IS NOT
 * NULL, discover.service.js) rather than inventing a new gate.
 */
const senderProfileComplete = async (userId) => {
  const rows = await sql`
    SELECT 1 FROM profiles WHERE user_id = ${userId} AND first_name IS NOT NULL LIMIT 1
  `;
  return rows.length > 0;
};

/** Lazily resolves one row's expiry in memory (no write) — used to decide what to return from a read. */
const withLazyExpiry = (row) => {
  if (row.status === "pending" && new Date(row.expires_at).getTime() <= Date.now()) {
    return { ...row, status: "expired" };
  }
  return row;
};

/**
 * Lazily PERSISTS the expiry for one row if it's actually due — a guarded
 * UPDATE, safe to call redundantly / concurrently (affects 0 rows if
 * another request already flipped it, or if it was accepted/declined/
 * withdrawn in the meantime).
 */
const persistExpiryIfDue = async (id) => {
  await sql`
    UPDATE play_calls
    SET status = 'expired', updated_at = NOW()
    WHERE id = ${id} AND status = 'pending' AND expires_at <= NOW()
  `;
};

const formatPlayCall = async (row, viewerId) => {
  const senderIsViewer = row.sender_id === viewerId;
  const otherUserId = senderIsViewer ? row.recipient_id : row.sender_id;
  const otherProfile = await getPublicProfile(otherUserId, { contextSportId: row.sport_id });

  return {
    id: row.id,
    direction: senderIsViewer ? "outgoing" : "incoming",
    sport: { id: row.sport_id, name: row.sport_name },
    format: row.format,
    contextNote: row.context_note,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    declinedAt: row.declined_at,
    withdrawnAt: row.withdrawn_at,
    conversationId: row.conversation_id,
    matchId: row.match_id,
    // "sender" on an incoming call, "recipient" on an outgoing one — named
    // by role, not by a fixed key, so the client never has to branch on
    // direction just to find "the other person."
    [senderIsViewer ? "recipient" : "sender"]: otherProfile,
  };
};

// ─── Create ──────────────────────────────────────────────────────────────

/**
 * Create a Play Call, with built-in mutual/reverse-call resolution (locked
 * decision — see the final report's "Reverse Play Call Handling" section
 * for the full race-safety reasoning): if the recipient already has a
 * PENDING call to the sender for the same sport, this call is instead
 * treated as accepting THAT one — no new row is inserted, exactly one
 * planning DM is created/reused, and the pre-existing row (now accepted)
 * is returned.
 */
export const createPlayCall = async (senderId, recipientId, { sportId, format, contextNote }) => {
  if (senderId === recipientId) throw new Error("SELF_PLAY_CALL");
  if (!Number.isFinite(sportId)) throw new Error("SPORT_NOT_SELECTED");
  if (format && !RATING_FORMATS.includes(format)) throw new Error("INVALID_FORMAT");
  if (contextNote != null && (typeof contextNote !== "string" || contextNote.length > 280)) {
    throw new Error("INVALID_CONTEXT_NOTE");
  }

  const sportName = await sportExists(sportId);
  if (!sportName) throw new Error("SPORT_NOT_FOUND");

  if (!(await senderProfileComplete(senderId))) throw new Error("SENDER_PROFILE_INCOMPLETE");
  if (!(await userHasSport(senderId, sportId))) throw new Error("SPORT_NOT_SELECTED");
  if (!(await userExists(recipientId))) throw new Error("USER_NOT_FOUND");
  if (await isBlockedEitherDirection(senderId, recipientId)) throw new Error("USER_BLOCKED");

  const trimmedNote = contextNote?.trim() || null;

  // Step 1 — atomic, guarded attempt to flip a reverse pending call
  // (recipient -> sender, same sport) into accepted. This single UPDATE is
  // the actual race-closing primitive: under concurrent createPlayCall
  // calls from both sides, whichever executes this UPDATE first wins and
  // the other's later attempt (Step 1 or the INSERT in Step 2) finds
  // nothing left to duplicate.
  const flipped = await sql`
    UPDATE play_calls
    SET status = 'accepted', accepted_at = NOW(), updated_at = NOW()
    WHERE sender_id = ${recipientId} AND recipient_id = ${senderId} AND sport_id = ${sportId}
      AND status = 'pending' AND expires_at > NOW()
    RETURNING *
  `;

  if (flipped.length > 0) {
    const resolved = await finalizeMutualAcceptance(flipped[0], senderId);
    return formatPlayCall({ ...resolved, sport_name: sportName }, senderId);
  }

  // Step 2 — normal path: no reverse call to resolve, create a new pending one.
  const expiresAt = new Date(Date.now() + PLAY_CALL_TTL_MS);
  try {
    const inserted = await sql`
      INSERT INTO play_calls (sender_id, recipient_id, sport_id, format, context_note, expires_at)
      VALUES (${senderId}, ${recipientId}, ${sportId}, ${format ?? null}, ${trimmedNote}, ${expiresAt})
      RETURNING *
    `;
    const row = inserted[0];

    await notifyUser(recipientId, {
      type: "play_call_received",
      title: "New Play Call",
      message: `Someone wants to play ${sportName} with you.`,
      actionStatus: "pending",
      referenceId: row.id,
      referenceType: "play_call",
      actorId: senderId,
    });

    return formatPlayCall({ ...row, sport_name: sportName }, senderId);
  } catch (err) {
    if (err.code === "23505") throw new Error("PLAY_CALL_ALREADY_PENDING", { cause: err });
    throw err;
  }
};

/**
 * Shared by both the reverse-call resolution in createPlayCall AND the
 * defensive reverse-call cleanup in acceptPlayCall (see that function) —
 * one place that creates/reuses exactly one DM and notifies both users,
 * so mutual acceptance behaves identically no matter which path triggered
 * it. `newlyAcceptedRow` must already be in `status = 'accepted'`.
 */
const finalizeMutualAcceptance = async (newlyAcceptedRow, accepterActingAsId) => {
  const conversationId = await getOrCreateDmConversation(
    newlyAcceptedRow.sender_id,
    newlyAcceptedRow.recipient_id,
  );

  const updated = await sql`
    UPDATE play_calls SET conversation_id = ${conversationId}, updated_at = NOW()
    WHERE id = ${newlyAcceptedRow.id}
    RETURNING *
  `;

  // Defensive cleanup: if a SECOND reverse-direction pending row for the
  // same pair+sport somehow also exists (the narrow window described in
  // the final report's race-safety section), withdraw it now rather than
  // leaving a stale actionable duplicate — mutual acceptance already
  // happened via `newlyAcceptedRow`.
  await sql`
    UPDATE play_calls
    SET status = 'withdrawn', withdrawn_at = NOW(), updated_at = NOW()
    WHERE sender_id = ${newlyAcceptedRow.recipient_id} AND recipient_id = ${newlyAcceptedRow.sender_id}
      AND sport_id = ${newlyAcceptedRow.sport_id} AND status = 'pending' AND id <> ${newlyAcceptedRow.id}
  `;

  await notifyUser(
    accepterActingAsId === newlyAcceptedRow.sender_id
      ? newlyAcceptedRow.recipient_id
      : newlyAcceptedRow.sender_id,
    {
      type: "play_call_accepted",
      title: "Play Call accepted",
      message: "You're both in — start planning your game.",
      referenceId: newlyAcceptedRow.id,
      referenceType: "play_call",
      actorId: accepterActingAsId,
    },
  );

  return updated[0];
};

// ─── Reads ───────────────────────────────────────────────────────────────

export const listIncomingPlayCalls = async (userId) => {
  const rows = await sql`
    SELECT pc.*, s.name AS sport_name
    FROM play_calls pc
    JOIN sports s ON s.id = pc.sport_id
    WHERE pc.recipient_id = ${userId}
    ORDER BY pc.created_at DESC
  `;
  const withExpiry = rows.map(withLazyExpiry);
  await Promise.all(
    withExpiry
      .filter((r) => r.status === "expired" && r.expires_at)
      .map((r) => persistExpiryIfDue(r.id)),
  );
  return Promise.all(withExpiry.map((r) => formatPlayCall(r, userId)));
};

export const listOutgoingPlayCalls = async (userId) => {
  const rows = await sql`
    SELECT pc.*, s.name AS sport_name
    FROM play_calls pc
    JOIN sports s ON s.id = pc.sport_id
    WHERE pc.sender_id = ${userId}
    ORDER BY pc.created_at DESC
  `;
  const withExpiry = rows.map(withLazyExpiry);
  await Promise.all(
    withExpiry
      .filter((r) => r.status === "expired" && r.expires_at)
      .map((r) => persistExpiryIfDue(r.id)),
  );
  return Promise.all(withExpiry.map((r) => formatPlayCall(r, userId)));
};

/** Only the sender or recipient may fetch a single Play Call — never a generic "any authenticated user." */
export const getPlayCallById = async (id, userId) => {
  const rows = await sql`
    SELECT pc.*, s.name AS sport_name
    FROM play_calls pc
    JOIN sports s ON s.id = pc.sport_id
    WHERE pc.id = ${id}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  if (row.sender_id !== userId && row.recipient_id !== userId)
    throw new Error("PLAY_CALL_NOT_ACCESSIBLE");

  const resolved = withLazyExpiry(row);
  if (resolved.status === "expired") await persistExpiryIfDue(row.id);
  return formatPlayCall(resolved, userId);
};

/**
 * Look up the Play Call (if any) that produced a given DM conversation —
 * Phase P11.6's "accepted Play Call context inside the DM" needs this
 * because conversations carry no playCallId of their own; play_calls is
 * the side that holds conversation_id, not the reverse. Read-only, reuses
 * the exact same "sender or recipient only" authorization as
 * getPlayCallById. Returns null (not an error) when no Play Call
 * conversation_id matches — most DMs were never a Play Call at all, that
 * is the ordinary case, not a failure one.
 */
export const getPlayCallByConversationId = async (conversationId, userId) => {
  const rows = await sql`
    SELECT pc.*, s.name AS sport_name
    FROM play_calls pc
    JOIN sports s ON s.id = pc.sport_id
    WHERE pc.conversation_id = ${conversationId}
      AND (pc.sender_id = ${userId} OR pc.recipient_id = ${userId})
    ORDER BY pc.created_at DESC
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;

  const resolved = withLazyExpiry(row);
  if (resolved.status === "expired") await persistExpiryIfDue(row.id);
  return formatPlayCall(resolved, userId);
};

// ─── Mutations ───────────────────────────────────────────────────────────

/**
 * Recipient accepts. The guarded UPDATE below is the sole correctness
 * primitive for every race in the final report's "Accept" scenarios (two
 * simultaneous accepts, accept-vs-withdraw, accept-vs-expiry-boundary):
 * exactly one concurrent caller can ever affect a row, every other caller
 * observes 0 rows affected and gets a precise error instead.
 */
export const acceptPlayCall = async (id, userId) => {
  const existingRows = await sql`SELECT * FROM play_calls WHERE id = ${id} LIMIT 1`;
  const existing = existingRows[0];
  if (!existing) throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  if (existing.recipient_id !== userId) throw new Error("NOT_PLAY_CALL_RECIPIENT");

  if (await isBlockedEitherDirection(existing.sender_id, existing.recipient_id)) {
    throw new Error("USER_BLOCKED");
  }

  const updated = await sql`
    UPDATE play_calls
    SET status = 'accepted', accepted_at = NOW(), updated_at = NOW()
    WHERE id = ${id} AND status = 'pending' AND expires_at > NOW()
    RETURNING *
  `;

  if (updated.length === 0) {
    // Distinguish "was already resolved / raced" from "genuinely expired"
    // for a precise error, re-reading the current row.
    const currentRows =
      await sql`SELECT status, expires_at FROM play_calls WHERE id = ${id} LIMIT 1`;
    const current = currentRows[0];
    if (
      current &&
      current.status === "pending" &&
      new Date(current.expires_at).getTime() <= Date.now()
    ) {
      await persistExpiryIfDue(id);
      throw new Error("PLAY_CALL_EXPIRED");
    }
    throw new Error("PLAY_CALL_NOT_PENDING");
  }

  const resolved = await finalizeMutualAcceptance(updated[0], userId);
  await updateActionStatusByReference(id, "accepted");

  const sportRows = await sql`SELECT name FROM sports WHERE id = ${resolved.sport_id} LIMIT 1`;
  return formatPlayCall({ ...resolved, sport_name: sportRows[0]?.name }, userId);
};

export const declinePlayCall = async (id, userId) => {
  const existingRows =
    await sql`SELECT sender_id, recipient_id, sport_id FROM play_calls WHERE id = ${id} LIMIT 1`;
  const existing = existingRows[0];
  if (!existing) throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  if (existing.recipient_id !== userId) throw new Error("NOT_PLAY_CALL_RECIPIENT");

  const updated = await sql`
    UPDATE play_calls
    SET status = 'declined', declined_at = NOW(), updated_at = NOW()
    WHERE id = ${id} AND status = 'pending' AND expires_at > NOW()
    RETURNING *
  `;

  if (updated.length === 0) {
    const currentRows =
      await sql`SELECT status, expires_at FROM play_calls WHERE id = ${id} LIMIT 1`;
    const current = currentRows[0];
    if (
      current &&
      current.status === "pending" &&
      new Date(current.expires_at).getTime() <= Date.now()
    ) {
      await persistExpiryIfDue(id);
      throw new Error("PLAY_CALL_EXPIRED");
    }
    throw new Error("PLAY_CALL_NOT_PENDING");
  }

  // No rejection counter, no stats — a plain, non-judgmental notice only.
  await notifyUser(existing.sender_id, {
    type: "play_call_declined",
    title: "Play Call declined",
    message: "This Play Call wasn't accepted.",
    referenceId: id,
    referenceType: "play_call",
    actorId: userId,
  });
  await updateActionStatusByReference(id, "declined");

  const sportRows = await sql`SELECT name FROM sports WHERE id = ${existing.sport_id} LIMIT 1`;
  return formatPlayCall({ ...updated[0], sport_name: sportRows[0]?.name }, userId);
};

export const withdrawPlayCall = async (id, userId) => {
  const existingRows =
    await sql`SELECT sender_id, recipient_id, sport_id FROM play_calls WHERE id = ${id} LIMIT 1`;
  const existing = existingRows[0];
  if (!existing) throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  if (existing.sender_id !== userId) throw new Error("NOT_PLAY_CALL_SENDER");

  const updated = await sql`
    UPDATE play_calls
    SET status = 'withdrawn', withdrawn_at = NOW(), updated_at = NOW()
    WHERE id = ${id} AND status = 'pending'
    RETURNING *
  `;

  if (updated.length === 0) {
    throw new Error("PLAY_CALL_NOT_PENDING");
  }

  // Withdrawal is intentionally silent to the recipient — same "no
  // negative public signal" principle the product spec applies to Skip
  // and Decline. Their notification's Accept/Decline buttons are simply
  // retired (action_status flips so the presenter stops rendering them);
  // no new notification is created telling them it was withdrawn.
  await updateActionStatusByReference(id, "withdrawn");

  const sportRows = await sql`SELECT name FROM sports WHERE id = ${existing.sport_id} LIMIT 1`;
  return formatPlayCall({ ...updated[0], sport_name: sportRows[0]?.name }, userId);
};

/**
 * Link an accepted Play Call to a real match the caller just created
 * (Phase P11.7 — "Create Match" from the planning conversation). Purely
 * informational bookkeeping: never creates a match, never adds
 * participants, never touches attendance/MVP/Competitive Rating. The
 * match itself was already created through the existing, unmodified
 * createMatch flow before this is ever called.
 *
 * Authorization/validity, all enforced here (never trust the client):
 *   - caller must be the Play Call's sender or recipient
 *   - the Play Call must be 'accepted' (a pending/declined/expired/
 *     withdrawn call never had a planning conversation, so linking one to
 *     a match makes no sense)
 *   - caller must be the match's creator (proves they're the one who
 *     just went through Create Match, not an arbitrary participant)
 *   - the match must not be cancelled
 *   - idempotent: linking the SAME match again is a harmless no-op;
 *     linking a DIFFERENT match once one is already set is rejected
 *     outright — "linked match cannot be silently replaced" (locked
 *     product decision) — the caller would need a fresh Play Call for a
 *     second match.
 */
export const linkPlayCallToMatch = async (playCallId, userId, matchId) => {
  const playCallRows = await sql`
    SELECT id, sender_id, recipient_id, status, match_id, sport_id
    FROM play_calls WHERE id = ${playCallId} LIMIT 1
  `;
  const playCall = playCallRows[0];
  if (!playCall) throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  if (playCall.sender_id !== userId && playCall.recipient_id !== userId) {
    throw new Error("PLAY_CALL_NOT_ACCESSIBLE");
  }
  if (playCall.status !== "accepted") throw new Error("PLAY_CALL_NOT_ACCEPTED");

  const matchRows =
    await sql`SELECT id, creator_id, status FROM matches WHERE id = ${matchId} LIMIT 1`;
  const match = matchRows[0];
  if (!match) throw new Error("MATCH_NOT_FOUND");
  if (match.creator_id !== userId) throw new Error("NOT_MATCH_CREATOR");
  if (match.status === "cancelled") throw new Error("MATCH_CANCELLED");

  if (playCall.match_id && playCall.match_id !== matchId) {
    throw new Error("PLAY_CALL_ALREADY_LINKED");
  }

  const updated = await sql`
    UPDATE play_calls
    SET match_id = ${matchId}, updated_at = NOW()
    WHERE id = ${playCallId} AND (match_id IS NULL OR match_id = ${matchId})
    RETURNING *
  `;
  if (updated.length === 0) {
    // Lost a race against a concurrent link attempt for a different match.
    throw new Error("PLAY_CALL_ALREADY_LINKED");
  }

  const sportRows2 = await sql`SELECT name FROM sports WHERE id = ${playCall.sport_id} LIMIT 1`;
  return formatPlayCall({ ...updated[0], sport_name: sportRows2[0]?.name }, userId);
};

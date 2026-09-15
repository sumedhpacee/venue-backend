import { sql } from "../config/db.js";
import {
  isRatingSupported,
  SIDE_SIZE_BY_FORMAT,
  STARTING_RATING,
  K_FACTOR,
  ALGORITHM_VERSION,
  PLACEMENT_GAMES,
  VALIDATION_WINDOW_HOURS,
  calculateEloChange,
  averageRating,
} from "../utils/competitiveRating.js";

// Same business-time convention as matches.service.js (BUSINESS_TZ) — kept
// as a local, separately-named constant rather than importing the other
// module's private const, to keep this feature's file fully self-contained
// per the "one file per feature" project rule.
const BUSINESS_TZ = "Asia/Kolkata";

const resolveSportId = async (sportName) => {
  const rows = await sql`SELECT id FROM sports WHERE name = ${sportName} LIMIT 1`;
  return rows[0]?.id ?? null;
};

/**
 * Genuine participants of a match — identical definition to
 * matches.service.js's getMatchParticipantIds (creator + accepted
 * joiners). Duplicated rather than imported, again for file independence;
 * if this definition ever needs to change, matches.service.js's copy is
 * the canonical one it must stay in sync with.
 */
const getMatchParticipantIds = async (matchId) => {
  const rows = await sql`
    SELECT m.creator_id AS user_id FROM matches m WHERE m.id = ${matchId}
    UNION
    SELECT jr.requester_id AS user_id FROM match_join_requests jr
    WHERE jr.match_id = ${matchId} AND jr.status = 'accepted'
  `;
  return new Set(rows.map((r) => r.user_id));
};

/** Loads a match's core rating-relevant fields, or null if it doesn't exist. */
const getMatchCore = async (matchId) => {
  const rows = await sql`
    SELECT m.id, m.creator_id, m.match_type, m.status, m.format, m.roster_frozen_at,
           m.match_date, m.start_time, s.id AS sport_id, s.name AS sport_name,
           (
             m.match_date < (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
             OR (
               m.match_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
               AND m.start_time <= (NOW() AT TIME ZONE ${BUSINESS_TZ})::time
             )
           ) AS is_past
    FROM matches m
    JOIN sports s ON s.id = m.sport_id
    WHERE m.id = ${matchId}
    LIMIT 1
  `;
  return rows[0] ?? null;
};

// ─── 1. Format ──────────────────────────────────────────────────────────

/**
 * Set (or change) a match's rating format. Creator-only, and only before
 * the roster is frozen (changing format after sides/result exist would
 * invalidate already-recorded side sizes). Does NOT require the match to
 * be match_type='competitive' — a casual/practice match may still be
 * tagged with a format for display purposes, it simply will never become
 * rating-eligible (see isMatchRatingEligible) without match_type also
 * being 'competitive'.
 */
export const setMatchFormat = async (matchId, creatorId, format) => {
  const match = await getMatchCore(matchId);
  if (!match || match.creator_id !== creatorId) throw new Error("MATCH_NOT_FOUND_OR_NOT_CREATOR");
  if (match.roster_frozen_at) throw new Error("ROSTER_ALREADY_FROZEN");
  if (!SIDE_SIZE_BY_FORMAT[format]) throw new Error("INVALID_FORMAT");

  await sql`UPDATE matches SET format = ${format}, updated_at = NOW() WHERE id = ${matchId}`;
  return { matchId, format, ratingSupported: isRatingSupported(match.sport_name, format) };
};

// ─── 2. Sides / roster ──────────────────────────────────────────────────

/**
 * Assign the two sides for a match. Creator-only, pre-freeze only. Fully
 * replaces any previous (pre-freeze) side assignment — safe to call
 * repeatedly while the creator is still setting things up, since nothing
 * is rating-relevant yet until the roster is frozen at result-submission
 * time (see submitMatchResult).
 *
 * Validation, in order: format must be set; side sizes must exactly match
 * SIDE_SIZE_BY_FORMAT[format] (locked decision — no unequal sides, no
 * substitutes); every listed user must be a genuine match participant
 * (getMatchParticipantIds) — this alone rules out guests/unknown users,
 * since match_side_players.user_id is a real FK to users(id) and every
 * value here is checked against participantIds first; and no user may
 * appear on both sides.
 */
export const setMatchSides = async (matchId, creatorId, sideAUserIds, sideBUserIds) => {
  const match = await getMatchCore(matchId);
  if (!match || match.creator_id !== creatorId) throw new Error("MATCH_NOT_FOUND_OR_NOT_CREATOR");
  if (match.roster_frozen_at) throw new Error("ROSTER_ALREADY_FROZEN");
  if (!match.format) throw new Error("FORMAT_NOT_SET");

  const expectedSize = SIDE_SIZE_BY_FORMAT[match.format];
  if (!Array.isArray(sideAUserIds) || !Array.isArray(sideBUserIds)) {
    throw new Error("INVALID_SIDES");
  }
  if (sideAUserIds.length !== expectedSize || sideBUserIds.length !== expectedSize) {
    throw new Error("INVALID_SIDE_SIZE");
  }

  const sideASet = new Set(sideAUserIds);
  const sideBSet = new Set(sideBUserIds);
  if (sideASet.size !== sideAUserIds.length || sideBSet.size !== sideBUserIds.length) {
    throw new Error("DUPLICATE_PLAYER_ON_SIDE");
  }
  const overlap = [...sideASet].some((id) => sideBSet.has(id));
  if (overlap) throw new Error("PLAYER_ON_BOTH_SIDES");

  const participantIds = await getMatchParticipantIds(matchId);
  for (const userId of [...sideAUserIds, ...sideBUserIds]) {
    if (!participantIds.has(userId)) throw new Error("NOT_A_MATCH_PARTICIPANT");
  }

  // Delete-then-reinsert, allowed only pre-freeze (guarded above) — after
  // freeze, side membership is immutable outside the dispute/correction flow.
  const rows = await sql`
    SELECT id, side_label FROM match_sides WHERE match_id = ${matchId}
  `;
  let sideAId = rows.find((r) => r.side_label === "A")?.id;
  let sideBId = rows.find((r) => r.side_label === "B")?.id;

  const queries = [];
  if (!sideAId) {
    const inserted = await sql`
      INSERT INTO match_sides (match_id, side_label) VALUES (${matchId}, 'A') RETURNING id
    `;
    sideAId = inserted[0].id;
  }
  if (!sideBId) {
    const inserted = await sql`
      INSERT INTO match_sides (match_id, side_label) VALUES (${matchId}, 'B') RETURNING id
    `;
    sideBId = inserted[0].id;
  }

  queries.push(sql`DELETE FROM match_side_players WHERE match_id = ${matchId}`);
  for (const userId of sideAUserIds) {
    queries.push(sql`
      INSERT INTO match_side_players (match_side_id, match_id, user_id)
      VALUES (${sideAId}, ${matchId}, ${userId})
    `);
  }
  for (const userId of sideBUserIds) {
    queries.push(sql`
      INSERT INTO match_side_players (match_side_id, match_id, user_id)
      VALUES (${sideBId}, ${matchId}, ${userId})
    `);
  }
  await sql.transaction(queries);

  return { matchId, sideA: sideAUserIds, sideB: sideBUserIds };
};

const getSidePlayers = async (matchId) => {
  const rows = await sql`
    SELECT ms.side_label, msp.user_id
    FROM match_side_players msp
    JOIN match_sides ms ON ms.id = msp.match_side_id
    WHERE msp.match_id = ${matchId}
  `;
  return {
    sideA: rows.filter((r) => r.side_label === "A").map((r) => r.user_id),
    sideB: rows.filter((r) => r.side_label === "B").map((r) => r.user_id),
  };
};

// ─── 3. Result submission ───────────────────────────────────────────────

/**
 * Full pre-result eligibility gate (locked decision §... "competitive
 * alone is necessary but not sufficient"). Throws a specific error for the
 * first unmet condition rather than a generic rejection, so the API/UI can
 * explain exactly why a match can't be rated yet.
 */
const assertResultEligible = async (match) => {
  if (match.match_type !== "competitive") throw new Error("MATCH_NOT_COMPETITIVE");
  if (!match.format) throw new Error("FORMAT_NOT_SET");
  if (!isRatingSupported(match.sport_name, match.format)) throw new Error("SPORT_FORMAT_NOT_RATED_V1");
  if (match.status === "cancelled") throw new Error("MATCH_CANCELLED");
  if (!match.is_past) throw new Error("MATCH_NOT_PAST");

  const { sideA, sideB } = await getSidePlayers(match.id);
  const expectedSize = SIDE_SIZE_BY_FORMAT[match.format];
  if (sideA.length !== expectedSize || sideB.length !== expectedSize) {
    throw new Error("SIDES_NOT_SET");
  }

  // Actual participation: every rostered player must have attendance
  // recorded as 'attended'. If ANY side player is a no-show, late-cancel,
  // or has no attendance record at all, the match stays entirely unrated
  // — never partially rate by silently dropping a player (locked
  // decision). The creator must go fix attendance (or accept the match
  // stays unrated) rather than the rating system inventing a workaround.
  const allSideUserIds = [...sideA, ...sideB];
  const attendanceRows = await sql`
    SELECT user_id, status FROM match_attendance
    WHERE match_id = ${match.id} AND user_id = ANY(${allSideUserIds})
  `;
  const attendanceByUser = new Map(attendanceRows.map((r) => [r.user_id, r.status]));
  for (const userId of allSideUserIds) {
    if (attendanceByUser.get(userId) !== "attended") throw new Error("ACTUAL_PARTICIPATION_NOT_CONFIRMED");
  }

  return { sideA, sideB };
};

/**
 * Submit a match result. Organiser-only (mirrors the locked UX: the
 * creator sees "Record result"). Freezes the roster on first submission
 * (locked decision: roster must be frozen before result processing).
 * Auto-confirms the submitter's OWN confirmation if — and only if — the
 * submitter is themself one of the actual side players (an organiser who
 * didn't play cannot confirm on anyone's behalf; this simply means their
 * submission also counts as their own player-confirmation, per the spec's
 * explicit wording).
 */
export const submitMatchResult = async (matchId, submitterId, { outcome, resultDetail = null }) => {
  const match = await getMatchCore(matchId);
  if (!match) throw new Error("MATCH_NOT_FOUND");
  if (match.creator_id !== submitterId) throw new Error("ONLY_CREATOR_CAN_SUBMIT_RESULT");
  if (!["side_a_win", "side_b_win", "draw"].includes(outcome)) throw new Error("INVALID_OUTCOME");

  const { sideA, sideB } = await assertResultEligible(match);

  const existingCurrent = await sql`
    SELECT id, status FROM match_results WHERE match_id = ${matchId} AND is_current LIMIT 1
  `;
  if (existingCurrent.length > 0) throw new Error("RESULT_ALREADY_SUBMITTED");

  const freezeQuery = match.roster_frozen_at
    ? null
    : sql`UPDATE matches SET roster_frozen_at = NOW(), updated_at = NOW() WHERE id = ${matchId}`;

  const validationDeadline = new Date(Date.now() + VALIDATION_WINDOW_HOURS * 60 * 60 * 1000);

  const insertQuery = sql`
    INSERT INTO match_results (match_id, outcome, result_detail, submitted_by, validation_deadline)
    VALUES (${matchId}, ${outcome}, ${resultDetail}, ${submitterId}, ${validationDeadline})
    RETURNING id, outcome, status, submitted_at, validation_deadline
  `;

  const queries = freezeQuery ? [freezeQuery, insertQuery] : [insertQuery];
  const results = await sql.transaction(queries);
  const resultRow = results[results.length - 1][0];

  // Submitter-as-player auto-confirmation, in its own follow-up statement
  // (needs the just-created result id, so it can't be in the same batch).
  const submitterIsPlayer = sideA.includes(submitterId) || sideB.includes(submitterId);
  if (submitterIsPlayer) {
    await sql`
      INSERT INTO match_result_confirmations (match_result_id, user_id)
      VALUES (${resultRow.id}, ${submitterId})
      ON CONFLICT (match_result_id, user_id) DO NOTHING
    `;
  }

  // A single-side-player submission could already meet the confirmation
  // threshold (e.g. singles where the submitter is one of the two
  // players); check immediately rather than waiting for a separate call.
  await maybeFinalizeResult(resultRow.id);

  return resultRow;
};

// ─── 4. Confirmation / dispute ──────────────────────────────────────────

/**
 * Confirmation threshold, per the locked spec:
 *  - Racket sports (singles/doubles): ALL actual side players must confirm.
 *  - Football (five_a_side): at least one confirmation from each side is
 *    treated as that side's designated representative — V1 has no
 *    separate "representative" role/selection UI, so the first player
 *    from each side to confirm satisfies the requirement. This is a
 *    deliberate, documented scope-narrowing of "designated representative"
 *    (see final report).
 * In both cases the creator alone can never satisfy the threshold merely
 * by submitting — they must ALSO appear as a confirmation, which only
 * happens if they are themselves an actual side player.
 */
const isConfirmationThresholdMet = (format, sideA, sideB, confirmedUserIds) => {
  const confirmedSet = new Set(confirmedUserIds);
  if (format === "five_a_side") {
    const aConfirmed = sideA.some((u) => confirmedSet.has(u));
    const bConfirmed = sideB.some((u) => confirmedSet.has(u));
    return aConfirmed && bConfirmed;
  }
  return [...sideA, ...sideB].every((u) => confirmedSet.has(u));
};

/** Checks the confirmation threshold and, if met, finalizes + rates the match. Safe to call repeatedly (idempotent). */
const maybeFinalizeResult = async (matchResultId) => {
  const resultRows = await sql`
    SELECT r.id, r.match_id, r.outcome, r.status, m.format
    FROM match_results r
    JOIN matches m ON m.id = r.match_id
    WHERE r.id = ${matchResultId} AND r.is_current
    LIMIT 1
  `;
  const result = resultRows[0];
  if (!result || result.status !== "pending_confirmation") return null;

  const { sideA, sideB } = await getSidePlayers(result.match_id);
  const confirmationRows = await sql`
    SELECT user_id FROM match_result_confirmations WHERE match_result_id = ${matchResultId}
  `;
  const confirmedUserIds = confirmationRows.map((r) => r.user_id);

  if (!isConfirmationThresholdMet(result.format, sideA, sideB, confirmedUserIds)) return null;

  await sql`UPDATE match_results SET status = 'confirmed', updated_at = NOW() WHERE id = ${matchResultId}`;
  await applyEloForMatchResult(matchResultId);
  return "confirmed";
};

/**
 * Record one participant's confirmation. Any actual side player (either
 * side) may confirm — not just the "other" side, since a racket match
 * requires every player's confirmation including the submitter's own (see
 * submitMatchResult's auto-confirmation for the common case where the
 * submitter IS a player). Idempotent: re-confirming does nothing new.
 */
export const confirmMatchResult = async (matchId, userId) => {
  const resultRows = await sql`
    SELECT id, status FROM match_results WHERE match_id = ${matchId} AND is_current LIMIT 1
  `;
  const result = resultRows[0];
  if (!result) throw new Error("NO_PENDING_RESULT");
  if (result.status === "disputed") throw new Error("RESULT_DISPUTED");
  if (result.status !== "pending_confirmation") throw new Error("RESULT_NOT_PENDING");

  const { sideA, sideB } = await getSidePlayers(matchId);
  if (!sideA.includes(userId) && !sideB.includes(userId)) throw new Error("NOT_A_SIDE_PLAYER");

  await sql`
    INSERT INTO match_result_confirmations (match_result_id, user_id)
    VALUES (${result.id}, ${userId})
    ON CONFLICT (match_result_id, user_id) DO NOTHING
  `;

  const finalized = await maybeFinalizeResult(result.id);
  return { matchResultId: result.id, status: finalized ?? "pending_confirmation" };
};

/**
 * Raise a dispute. Only while the current result is still
 * 'pending_confirmation' (see the design note in the implementation
 * report: disputing an already-RATED result is out of scope for the
 * dispute mechanism — that requires the separate, admin-only
 * correctMatchResult/replay flow instead). Any actual side player may
 * dispute, using one of the four locked reasons.
 */
export const disputeMatchResult = async (matchId, userId, reason, detail = null) => {
  const DISPUTE_REASONS = ["did_not_play", "wrong_team", "wrong_result", "wrong_result_details"];
  if (!DISPUTE_REASONS.includes(reason)) throw new Error("INVALID_DISPUTE_REASON");

  const resultRows = await sql`
    SELECT id, status FROM match_results WHERE match_id = ${matchId} AND is_current LIMIT 1
  `;
  const result = resultRows[0];
  if (!result) throw new Error("NO_PENDING_RESULT");
  if (result.status !== "pending_confirmation") throw new Error("RESULT_NOT_DISPUTABLE");

  const { sideA, sideB } = await getSidePlayers(matchId);
  if (!sideA.includes(userId) && !sideB.includes(userId)) throw new Error("NOT_A_SIDE_PLAYER");

  const inserted = await sql.transaction([
    sql`
      INSERT INTO match_result_disputes (match_result_id, raised_by, reason, detail)
      VALUES (${result.id}, ${userId}, ${reason}, ${detail})
      RETURNING id, reason, detail, raised_at, status
    `,
    sql`UPDATE match_results SET status = 'disputed', updated_at = NOW() WHERE id = ${result.id}`,
  ]);

  return inserted[0][0];
};

/**
 * Admin resolves a dispute. `valid = false` (dispute rejected): the result
 * reverts to pending_confirmation so normal confirmation can resume.
 * `valid = true` (dispute upheld): the dispute is closed here, but the
 * actual fix is a separate correctMatchResult call by the same admin —
 * this function does not itself change the outcome, only unblocks/records
 * the dispute's resolution (kept as two simple, composable steps rather
 * than one function trying to do both).
 */
export const resolveMatchResultDispute = async (disputeId, resolverId, { valid, resolution }) => {
  const disputeRows = await sql`
    SELECT id, match_result_id, status FROM match_result_disputes WHERE id = ${disputeId} LIMIT 1
  `;
  const dispute = disputeRows[0];
  if (!dispute) throw new Error("DISPUTE_NOT_FOUND");
  if (dispute.status !== "open") throw new Error("DISPUTE_ALREADY_RESOLVED");

  const queries = [
    sql`
      UPDATE match_result_disputes
      SET status = 'resolved', resolution = ${resolution ?? null}, resolved_by = ${resolverId}, resolved_at = NOW(), updated_at = NOW()
      WHERE id = ${disputeId}
    `,
  ];
  if (!valid) {
    queries.push(sql`
      UPDATE match_results SET status = 'pending_confirmation', updated_at = NOW() WHERE id = ${dispute.match_result_id}
    `);
  }
  await sql.transaction(queries);
  return { disputeId, valid: !!valid };
};

/**
 * Batch job (unwired to any scheduler in V1, same precedent as
 * matches.service.js's expireOldMatches): marks any result whose
 * validation window has passed without reaching 'confirmed' as
 * 'unverified_expired'. Never rated — silence never implies agreement.
 */
export const expireUnverifiedResults = async () => {
  const rows = await sql`
    UPDATE match_results
    SET status = 'unverified_expired', updated_at = NOW()
    WHERE is_current AND status = 'pending_confirmation' AND validation_deadline < NOW()
    RETURNING id, match_id
  `;
  return rows;
};

// ─── 5. Elo application ─────────────────────────────────────────────────

const outcomeToActualA = (outcome) => {
  if (outcome === "side_a_win") return 1;
  if (outcome === "side_b_win") return 0;
  return 0.5; // draw
};

/**
 * Reads or lazily-initializes a player's current cached rating for a
 * sport+format, WITHOUT writing (used for reads outside a transaction;
 * writes happen via upsertPlayerRating). A player with no row yet is,
 * conceptually, exactly at STARTING_RATING with zero rated matches.
 */
const getCurrentRating = async (userId, sportId, format) => {
  const rows = await sql`
    SELECT rating, rated_matches_count FROM player_sport_ratings
    WHERE user_id = ${userId} AND sport_id = ${sportId} AND format = ${format}
    LIMIT 1
  `;
  // NUMERIC columns come back from pg as strings, not numbers — must coerce
  // before any arithmetic, or `pre + change` silently string-concatenates
  // instead of adding.
  if (rows.length === 0) return { rating: STARTING_RATING, rated_matches_count: 0 };
  return { rating: Number(rows[0].rating), rated_matches_count: rows[0].rated_matches_count };
};

/**
 * Apply Elo for a just-confirmed match result. This is the ONLY place
 * that creates rating_events for a fresh (non-replay) confirmation.
 * Duplicate-safe: the partial unique index on rating_events
 * (match_result_id, user_id) WHERE event_status = 'active' makes a second
 * concurrent call for the same result fail its insert rather than
 * double-apply — callers should treat a unique-violation here as "already
 * applied," not surface it as a hard error.
 */
const applyEloForMatchResult = async (matchResultId) => {
  const rows = await sql`
    SELECT r.id, r.match_id, r.outcome, m.sport_id, m.format
    FROM match_results r
    JOIN matches m ON m.id = r.match_id
    WHERE r.id = ${matchResultId}
    LIMIT 1
  `;
  const result = rows[0];
  if (!result) throw new Error("RESULT_NOT_FOUND");

  // Already-rated guard: an active rating_event already exists for this
  // result — nothing to do (idempotent re-entry, e.g. a retried request).
  const existing = await sql`
    SELECT 1 FROM rating_events WHERE match_result_id = ${matchResultId} AND event_status = 'active' LIMIT 1
  `;
  if (existing.length > 0) return;

  const { sideA, sideB } = await getSidePlayers(result.match_id);

  const sideARatings = await Promise.all(sideA.map((u) => getCurrentRating(u, result.sport_id, result.format)));
  const sideBRatings = await Promise.all(sideB.map((u) => getCurrentRating(u, result.sport_id, result.format)));

  const avgA = averageRating(sideARatings.map((r) => r.rating));
  const avgB = averageRating(sideBRatings.map((r) => r.rating));
  const actualA = outcomeToActualA(result.outcome);
  const { expectedA, changeA } = calculateEloChange(avgA, avgB, actualA, K_FACTOR);

  const writeQueries = [];

  const applyToSide = (userIds, ratings, change, expected, actual, opponentAvg) => {
    userIds.forEach((userId, i) => {
      const pre = ratings[i].rating;
      const post = pre + change;
      const sideLabel = userIds === sideA ? "A" : "B";

      writeQueries.push(sql`
        INSERT INTO rating_events (
          user_id, sport_id, format, match_id, match_result_id, side_label,
          pre_rating, opponent_side_rating, expected_outcome, actual_outcome,
          rating_delta, post_rating, k_factor, algorithm_version
        ) VALUES (
          ${userId}, ${result.sport_id}, ${result.format}, ${result.match_id}, ${matchResultId}, ${sideLabel},
          ${pre}, ${opponentAvg}, ${expected}, ${actual},
          ${change}, ${post}, ${K_FACTOR}, ${ALGORITHM_VERSION}
        )
      `);

      writeQueries.push(sql`
        INSERT INTO player_sport_ratings (user_id, sport_id, format, rating, rated_matches_count, last_rated_match_at, updated_at)
        VALUES (${userId}, ${result.sport_id}, ${result.format}, ${post}, 1, NOW(), NOW())
        ON CONFLICT (user_id, sport_id, format) DO UPDATE SET
          rating = ${post},
          rated_matches_count = player_sport_ratings.rated_matches_count + 1,
          last_rated_match_at = NOW(),
          updated_at = NOW()
      `);
    });
  };

  applyToSide(sideA, sideARatings, changeA, expectedA, actualA, avgB);
  applyToSide(sideB, sideBRatings, -changeA, 1 - expectedA, 1 - actualA, avgA);

  await sql.transaction(writeQueries);
};

// ─── 6. Corrections / deterministic replay ─────────────────────────────

/**
 * Admin-only. Corrects an already-CONFIRMED (already-rated) match result.
 * Inserts a new match_results version (linked via previous_result_id),
 * supersedes the old one, then deterministically replays every
 * subsequent rating event — in chronological match order, tie-broken by
 * match id — for every (user, sport, format) dimension touched by this
 * match's side players.
 *
 * Known V1 limitation (documented, not silently glossed over): a
 * correction can change a rated match's OUTCOME. It cannot retroactively
 * make a previously-rated match become newly ineligible/unrated — that
 * "un-rate" case is out of scope for V1's correction flow.
 */
export const correctMatchResult = async (matchId, correctorId, { outcome, resultDetail = null, correctionReason }) => {
  if (!["side_a_win", "side_b_win", "draw"].includes(outcome)) throw new Error("INVALID_OUTCOME");
  if (!correctionReason || !correctionReason.trim()) throw new Error("CORRECTION_REASON_REQUIRED");

  const currentRows = await sql`
    SELECT id, outcome, status FROM match_results WHERE match_id = ${matchId} AND is_current LIMIT 1
  `;
  const current = currentRows[0];
  if (!current) throw new Error("NO_RESULT_TO_CORRECT");
  if (current.status !== "confirmed") throw new Error("RESULT_NOT_CONFIRMED_YET");

  const validationDeadline = new Date(Date.now() + VALIDATION_WINDOW_HOURS * 60 * 60 * 1000);

  const inserted = await sql.transaction([
    sql`UPDATE match_results SET is_current = false, updated_at = NOW() WHERE id = ${current.id}`,
    sql`
      INSERT INTO match_results (
        match_id, outcome, result_detail, submitted_by, status, validation_deadline,
        is_current, previous_result_id, correction_reason, corrected_by, corrected_at
      ) VALUES (
        ${matchId}, ${outcome}, ${resultDetail}, ${correctorId}, 'confirmed', ${validationDeadline},
        true, ${current.id}, ${correctionReason}, ${correctorId}, NOW()
      )
      RETURNING id
    `,
  ]);
  const newResultId = inserted[1][0].id;

  await replayRatingChain(matchId, newResultId);

  return { matchId, newResultId, correctedFrom: current.outcome, correctedTo: outcome };
};

/**
 * Deterministic replay: recomputes every rating_event from the corrected
 * match forward, across every (user, sport, format) dimension touched by
 * that match's side players, in chronological order (match_date,
 * start_time, match_id as the stable tie-breaker per the locked spec).
 *
 * Cross-player dependency handling: ratings are tracked in a shared
 * in-memory map keyed by userId as the timeline is walked match-by-match,
 * so if two affected players face each other again later in the replay
 * window, the second match correctly uses each other's just-replayed
 * values rather than stale cached ones. Players NOT in the affected set
 * keep their originally-recorded pre_rating for matches against them
 * (they were not touched, so it is still correct).
 */
const replayRatingChain = async (correctedMatchId, newResultId) => {
  const matchRow = (await sql`SELECT sport_id, format FROM matches WHERE id = ${correctedMatchId}`)[0];
  const { sport_id: sportId, format } = matchRow;
  const { sideA: seedSideA, sideB: seedSideB } = await getSidePlayers(correctedMatchId);
  const seedUserIds = [...seedSideA, ...seedSideB];

  // Every active rating_event for this dimension touching any seed user,
  // at or after the corrected match's own chronological position.
  const correctedMatchMeta = (await sql`
    SELECT match_date, start_time FROM matches WHERE id = ${correctedMatchId}
  `)[0];

  // Not SELECT DISTINCT — a match can appear once per affected side player,
  // so rows are deduped by match_id in JS below (a plain DISTINCT can't
  // coexist with ORDER BY on columns outside the select list in Postgres).
  const rawTimelineRows = await sql`
    SELECT re.match_id, re.match_result_id, m.match_date, m.start_time
    FROM rating_events re
    JOIN matches m ON m.id = re.match_id
    WHERE re.sport_id = ${sportId} AND re.format = ${format}
      AND re.event_status = 'active'
      AND re.user_id = ANY(${seedUserIds})
      AND (
        m.match_date > ${correctedMatchMeta.match_date}
        OR (m.match_date = ${correctedMatchMeta.match_date} AND m.start_time > ${correctedMatchMeta.start_time})
        -- Stable tie-break for matches sharing the exact same date+time
        -- (locked spec requirement): fall back to match id ordering.
        OR (m.match_date = ${correctedMatchMeta.match_date} AND m.start_time = ${correctedMatchMeta.start_time} AND m.id > ${correctedMatchId})
        OR re.match_id = ${correctedMatchId}
      )
    ORDER BY m.match_date ASC, m.start_time ASC, m.id ASC
  `;
  const seenMatchIds = new Set();
  const timelineRows = rawTimelineRows.filter((row) => {
    if (seenMatchIds.has(row.match_id)) return false;
    seenMatchIds.add(row.match_id);
    return true;
  });

  // ratingAsOf: userId -> replayed rating value, seeded as we go. Starts
  // empty; a user's rating for their first-encountered match in the
  // timeline falls back to that match's originally-recorded pre_rating.
  const ratingAsOf = new Map();

  const getPreRating = async (userId, matchResultId) => {
    if (ratingAsOf.has(userId)) return ratingAsOf.get(userId);
    const row = (
      await sql`
        SELECT pre_rating FROM rating_events
        WHERE user_id = ${userId} AND match_result_id = ${matchResultId} AND event_status = 'active'
        LIMIT 1
      `
    )[0];
    return row ? Number(row.pre_rating) : STARTING_RATING;
  };

  const writeQueries = [];
  let finalTouchedRatings = new Map();

  for (const entry of timelineRows) {
    const isCorrectedMatch = entry.match_id === correctedMatchId;
    // oldResultId is where the (possibly stale) active event for this match
    // currently lives — always the id the timeline query found, even for
    // the corrected match itself. writeResultId is where the NEW/replayed
    // event should be written: the freshly-inserted result for the
    // corrected match, unchanged for every other match. Reading "what was
    // the original pre-match state" must always go through oldResultId —
    // using writeResultId there would look up a row that doesn't exist yet
    // for the corrected match, silently falling back to STARTING_RATING.
    const oldResultId = entry.match_result_id;
    const writeResultId = isCorrectedMatch ? newResultId : oldResultId;

    const outcomeRow = (
      await sql`SELECT outcome FROM match_results WHERE id = ${writeResultId} AND is_current LIMIT 1`
    )[0];
    if (!outcomeRow) continue; // defensive: skip if somehow no current result (shouldn't happen)

    const { sideA, sideB } = await getSidePlayers(entry.match_id);

    const sideAPre = await Promise.all(sideA.map((u) => getPreRating(u, oldResultId)));
    const sideBPre = await Promise.all(sideB.map((u) => getPreRating(u, oldResultId)));
    const avgA = averageRating(sideAPre);
    const avgB = averageRating(sideBPre);
    const actualA = outcomeToActualA(outcomeRow.outcome);
    const { expectedA, changeA } = calculateEloChange(avgA, avgB, actualA, K_FACTOR);

    const oldEventRows = await sql`
      SELECT id, user_id FROM rating_events
      WHERE match_result_id = ${oldResultId} AND event_status = 'active'
    `;
    const oldEventByUser = new Map(oldEventRows.map((r) => [r.user_id, r.id]));

    const writeSide = (userIds, pres, change, expected, actual, opponentAvg, sideLabel) => {
      userIds.forEach((userId, i) => {
        const pre = pres[i];
        const post = pre + change;
        ratingAsOf.set(userId, post);
        finalTouchedRatings.set(userId, post);

        const oldEventId = oldEventByUser.get(userId);
        if (oldEventId) {
          writeQueries.push(sql`
            UPDATE rating_events SET event_status = 'superseded' WHERE id = ${oldEventId}
          `);
        }
        writeQueries.push(sql`
          INSERT INTO rating_events (
            user_id, sport_id, format, match_id, match_result_id, side_label,
            pre_rating, opponent_side_rating, expected_outcome, actual_outcome,
            rating_delta, post_rating, k_factor, algorithm_version, replay_of_event_id
          ) VALUES (
            ${userId}, ${sportId}, ${format}, ${entry.match_id}, ${writeResultId}, ${sideLabel},
            ${pre}, ${opponentAvg}, ${expected}, ${actual},
            ${change}, ${post}, ${K_FACTOR}, ${ALGORITHM_VERSION}, ${oldEventId ?? null}
          )
        `);
      });
    };

    writeSide(sideA, sideAPre, changeA, expectedA, actualA, avgB, "A");
    writeSide(sideB, sideBPre, -changeA, 1 - expectedA, 1 - actualA, avgA, "B");
  }

  // Update each touched player's cached current rating to their FINAL
  // replayed value (rated_matches_count/last_rated_match_at are untouched
  // by a correction — no match was added or removed, only outcomes shifted).
  for (const [userId, finalRating] of finalTouchedRatings.entries()) {
    writeQueries.push(sql`
      UPDATE player_sport_ratings SET rating = ${finalRating}, updated_at = NOW()
      WHERE user_id = ${userId} AND sport_id = ${sportId} AND format = ${format}
    `);
  }

  if (writeQueries.length > 0) {
    await sql.transaction(writeQueries);
  }
};

// ─── 7. Profile-facing reads ────────────────────────────────────────────

/**
 * Every (sport, format) rating this user has any history in. A user with
 * rated_matches_count = 0 IS the "not rated yet" case — the internal 1200
 * is never returned as `rating` in that case (locked decision), only
 * `ratedMatches: 0`; the caller/UI must show "Not rated yet" rather than
 * a number. placementComplete mirrors the locked 5-game threshold.
 */
export const getMyCompetitiveRatings = async (userId) => {
  const rows = await sql`
    SELECT s.name AS sport, p.format, p.rating, p.rated_matches_count, p.last_rated_match_at
    FROM player_sport_ratings p
    JOIN sports s ON s.id = p.sport_id
    WHERE p.user_id = ${userId} AND p.rated_matches_count > 0
    ORDER BY p.last_rated_match_at DESC
  `;
  return rows.map((r) => ({
    sport: r.sport,
    format: r.format,
    rating: Math.round(Number(r.rating)),
    ratedMatches: r.rated_matches_count,
    placementComplete: r.rated_matches_count >= PLACEMENT_GAMES,
    lastRatedMatchAt: r.last_rated_match_at,
  }));
};

/** Rating-relevant status for one match — powers the mobile result/side-setup UI. */
export const getMatchRatingStatus = async (matchId, userId) => {
  const match = await getMatchCore(matchId);
  if (!match) throw new Error("MATCH_NOT_FOUND");

  const participantIds = await getMatchParticipantIds(matchId);
  if (match.creator_id !== userId && !participantIds.has(userId)) throw new Error("NOT_A_MATCH_PARTICIPANT");

  const { sideA, sideB } = await getSidePlayers(matchId);
  const resultRows = await sql`
    SELECT id, outcome, result_detail, status, submitted_at, validation_deadline
    FROM match_results WHERE match_id = ${matchId} AND is_current LIMIT 1
  `;
  const result = resultRows[0] ?? null;

  let confirmations = [];
  let disputes = [];
  let myRatingEvent = null;
  if (result) {
    confirmations = await sql`SELECT user_id, confirmed_at FROM match_result_confirmations WHERE match_result_id = ${result.id}`;
    disputes = await sql`SELECT id, raised_by, reason, detail, status, raised_at FROM match_result_disputes WHERE match_result_id = ${result.id}`;

    // The calling user's own rating outcome for THIS match, if the result
    // has actually been rated — this is what powers the mobile "1216 →
    // 1232 / +16" result card. Only meaningful once status === 'confirmed'
    // (an active event only ever exists once Elo has actually been
    // applied), so this is naturally null for every other status.
    if (result.status === "confirmed") {
      const eventRows = await sql`
        SELECT re.pre_rating, re.post_rating, re.rating_delta, re.opponent_side_rating,
               re.expected_outcome, re.actual_outcome, psr.rated_matches_count
        FROM rating_events re
        LEFT JOIN player_sport_ratings psr
          ON psr.user_id = re.user_id AND psr.sport_id = re.sport_id AND psr.format = re.format
        WHERE re.match_id = ${matchId} AND re.user_id = ${userId} AND re.event_status = 'active'
        LIMIT 1
      `;
      const event = eventRows[0];
      if (event) {
        myRatingEvent = {
          preRating: Math.round(Number(event.pre_rating)),
          postRating: Math.round(Number(event.post_rating)),
          delta: Math.round(Number(event.rating_delta)),
          opponentSideRating: Math.round(Number(event.opponent_side_rating)),
          expectedOutcome: Number(event.expected_outcome),
          actualOutcome: Number(event.actual_outcome),
          // Best-effort "as of now" placement context — see design note in
          // the final report: this reflects the CURRENT cached count, not
          // a historically-pinned snapshot at event time. Accurate for the
          // common case (viewing shortly after the match is rated).
          ratedMatchesCount: event.rated_matches_count ?? null,
        };
      }
    }
  }

  return {
    matchId,
    sportName: match.sport_name,
    format: match.format,
    ratingSupported: match.format ? isRatingSupported(match.sport_name, match.format) : false,
    rosterFrozen: !!match.roster_frozen_at,
    sideA,
    sideB,
    result: result
      ? {
          id: result.id,
          outcome: result.outcome,
          resultDetail: result.result_detail,
          status: result.status,
          submittedAt: result.submitted_at,
          validationDeadline: result.validation_deadline,
          confirmations: confirmations.map((c) => ({ userId: c.user_id, confirmedAt: c.confirmed_at })),
          disputes: disputes.map((d) => ({
            id: d.id,
            raisedBy: d.raised_by,
            reason: d.reason,
            detail: d.detail,
            status: d.status,
            raisedAt: d.raised_at,
          })),
        }
      : null,
    myRatingEvent,
  };
};

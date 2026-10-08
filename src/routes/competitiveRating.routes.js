import express from "express";
import {
  setMatchFormat,
  setMatchSides,
  getMatchRatingStatus,
  submitMatchResult,
  confirmMatchResult,
  disputeMatchResult,
  resolveMatchResultDispute,
  correctMatchResult,
  getMyCompetitiveRatings,
} from "../controllers/competitiveRating.controller.js";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware.js";
import { matchWriteLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at the bare /api/v1 root in app.js (same convention as
// paymentsRoutes — this file defines its own full paths, mixing
// /matches/:matchId/... and /competitive-rating/... rather than being
// nested a second time under /api/v1/matches).
const router = express.Router();

/**
 * @swagger
 * /api/v1/matches/{matchId}/rating-format:
 *   put:
 *     summary: Set a match's Competitive Rating format (creator only, pre-freeze only)
 *     description: >
 *       Competitive Rating V1 supported (sport, format) pairs: Badminton/
 *       Tennis/Table Tennis singles & doubles, Football five_a_side. Setting
 *       a format does not by itself make a match rated — match_type must
 *       also be 'competitive' and every other eligibility condition
 *       (sides set, roster frozen, actual participation, validated result)
 *       must be met before any rating is applied.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [format]
 *             properties:
 *               format:
 *                 type: string
 *                 enum: [singles, doubles, five_a_side]
 *     responses:
 *       200:
 *         description: Format set
 *       400:
 *         description: Validation error
 *       404:
 *         description: Match not found or you are not the creator
 *       409:
 *         description: Roster already frozen
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/matches/:matchId/rating-format", requireAuth, matchWriteLimiter, setMatchFormat);

/**
 * @swagger
 * /api/v1/matches/{matchId}/sides:
 *   put:
 *     summary: Assign match sides A and B (creator only, pre-freeze only)
 *     description: >
 *       Fully replaces any previous side assignment. Both arrays must
 *       exactly match the required side size for the match's format (1 for
 *       singles, 2 for doubles, 5 for five_a_side) — no unequal sides, no
 *       substitutes, no guests. Every listed user must be a genuine
 *       accepted participant of the match, and no user may appear on both
 *       sides. Becomes locked once the roster is frozen at result
 *       submission time.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sideA, sideB]
 *             properties:
 *               sideA:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *               sideB:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *     responses:
 *       200:
 *         description: Sides assigned
 *       400:
 *         description: Validation error
 *       404:
 *         description: Match not found or you are not the creator
 *       409:
 *         description: Roster already frozen
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/matches/:matchId/sides", requireAuth, matchWriteLimiter, setMatchSides);

/**
 * @swagger
 * /api/v1/matches/{matchId}/rating-status:
 *   get:
 *     summary: Get a match's Competitive Rating status (format, sides, roster freeze, result, confirmations, disputes)
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Rating status for this match
 *       403:
 *         description: You are not a participant in this match
 *       404:
 *         description: Match not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/matches/:matchId/rating-status", requireAuth, getMatchRatingStatus);

/**
 * @swagger
 * /api/v1/matches/{matchId}/result:
 *   post:
 *     summary: Submit a match result (creator only)
 *     description: >
 *       Freezes the roster on first submission. Every actual side player
 *       must have attendance recorded as 'attended' or the match stays
 *       entirely unrated. If the submitting creator is themself a rostered
 *       player, their submission also counts as their own confirmation.
 *       Draws use outcome "draw". Rating is applied only once every
 *       required confirmation is in (see /result/confirm).
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [outcome]
 *             properties:
 *               outcome:
 *                 type: string
 *                 enum: [side_a_win, side_b_win, draw]
 *               resultDetail:
 *                 type: string
 *     responses:
 *       201:
 *         description: Result submitted
 *       400:
 *         description: Validation / eligibility error
 *       403:
 *         description: Only the creator can submit a result
 *       404:
 *         description: Match not found
 *       409:
 *         description: A result was already submitted for this match
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/matches/:matchId/result", requireAuth, matchWriteLimiter, submitMatchResult);

/**
 * @swagger
 * /api/v1/matches/{matchId}/result/confirm:
 *   post:
 *     summary: Confirm the current pending result (any actual rostered side player)
 *     description: >
 *       Racket sports (singles/doubles) require EVERY rostered player's
 *       confirmation. Football (five_a_side) requires at least one
 *       confirmation from each side. Rating is applied automatically the
 *       moment the threshold is met. Idempotent — confirming twice has no
 *       extra effect.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Confirmation recorded (status is 'confirmed' if this completed the threshold)
 *       403:
 *         description: You are not a rostered player on either side
 *       404:
 *         description: No pending result for this match
 *       409:
 *         description: Result is disputed or not pending
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/matches/:matchId/result/confirm", requireAuth, matchWriteLimiter, confirmMatchResult);

/**
 * @swagger
 * /api/v1/matches/{matchId}/result/dispute:
 *   post:
 *     summary: Dispute the current pending result (any actual rostered side player)
 *     description: >
 *       Blocks rating from being applied while open. Only usable while the
 *       result is still pending_confirmation (an already-rated result must
 *       instead go through the admin correction flow). Reasons: I did not
 *       play, wrong team, wrong result, wrong result details.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason:
 *                 type: string
 *                 enum: [did_not_play, wrong_team, wrong_result, wrong_result_details]
 *               detail:
 *                 type: string
 *     responses:
 *       201:
 *         description: Dispute raised
 *       400:
 *         description: Validation error
 *       403:
 *         description: You are not a rostered player on either side
 *       404:
 *         description: No pending result for this match
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/matches/:matchId/result/dispute", requireAuth, matchWriteLimiter, disputeMatchResult);

/**
 * @swagger
 * /api/v1/matches/{matchId}/result/correct:
 *   put:
 *     summary: Correct an already-confirmed (already-rated) match result (admin only)
 *     description: >
 *       Inserts a new versioned result linked to the original and
 *       deterministically replays every subsequent rating event for every
 *       player touched by this match, in chronological match order. Never
 *       simply reverses the original delta. Full audit trail preserved —
 *       no rating_event is ever deleted, only marked superseded.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [outcome, correctionReason]
 *             properties:
 *               outcome:
 *                 type: string
 *                 enum: [side_a_win, side_b_win, draw]
 *               resultDetail:
 *                 type: string
 *               correctionReason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Result corrected and rating chain replayed
 *       400:
 *         description: Validation error
 *       403:
 *         description: Admin access required
 *       404:
 *         description: No confirmed result to correct
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/matches/:matchId/result/correct", requireAuth, requireAdmin, correctMatchResult);

/**
 * @swagger
 * /api/v1/competitive-rating/disputes/{disputeId}/resolve:
 *   put:
 *     summary: Resolve an open result dispute (admin only)
 *     description: >
 *       valid=false reverts the result to pending_confirmation so normal
 *       confirmation can resume. valid=true only closes the dispute —
 *       actually fixing the outcome requires a separate call to
 *       PUT /matches/{matchId}/result/correct.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: disputeId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [valid]
 *             properties:
 *               valid:
 *                 type: boolean
 *               resolution:
 *                 type: string
 *     responses:
 *       200:
 *         description: Dispute resolved
 *       400:
 *         description: Validation error
 *       403:
 *         description: Admin access required
 *       404:
 *         description: Dispute not found
 *       409:
 *         description: Dispute already resolved
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put(
  "/competitive-rating/disputes/:disputeId/resolve",
  requireAuth,
  requireAdmin,
  resolveMatchResultDispute,
);

/**
 * @swagger
 * /api/v1/competitive-rating/me:
 *   get:
 *     summary: Get the current user's Competitive Ratings, one entry per rated (sport, format)
 *     description: >
 *       Only returns dimensions with at least one rated match — a user with
 *       zero rated matches in a given sport/format simply has no entry
 *       (never a fabricated "1200"). Each entry includes ratedMatches and
 *       placementComplete (true at 5+ rated games) so the client can render
 *       "Not rated yet" / "X/5 rated games" / "Based on X rated games" per
 *       the locked display rules.
 *     tags: [Competitive Rating]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: This user's competitive ratings
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/competitive-rating/me", requireAuth, getMyCompetitiveRatings);

export default router;

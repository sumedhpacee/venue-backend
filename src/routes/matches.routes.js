import express from "express";
import {
  createMatch,
  getMatchesFeed,
  getMatchById,
  getMyCreatedMatches,
  getMyJoinedMatches,
  updateMatch,
  cancelMatch,
  requestToJoin,
  respondToJoinRequest,
  getJoinRequestsForMatch,
  getMyJoinRequests,
  getAllIncomingJoinRequests,
  dismissMatch,
  getMatchAttendance,
  recordMatchAttendance,
  getMatchMvp,
  setMatchMvp,
} from "../controllers/matches.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { matchWriteLimiter } from "../middleware/rateLimit.middleware.js";

const router = express.Router();

/**
 * @swagger
 * /api/v1/matches:
 *   post:
 *     summary: Create a new match
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sportName, matchDate, maxPlayers]
 *             properties:
 *               sportName:
 *                 type: string
 *                 description: Name of the sport (e.g. "Badminton", "Football")
 *               matchType:
 *                 type: string
 *                 enum: [casual, competitive, practice]
 *                 default: casual
 *               matchDate:
 *                 type: string
 *                 format: date
 *                 description: Match date (YYYY-MM-DD)
 *               startTime:
 *                 type: string
 *                 description: Start time (HH:MM)
 *               endTime:
 *                 type: string
 *                 description: End time (HH:MM), optional
 *               timeFlexible:
 *                 type: boolean
 *                 description: Whether the time is flexible (if true, startTime/endTime are optional)
 *                 default: false
 *               maxPlayers:
 *                 type: integer
 *                 minimum: 1
 *               skillLevel:
 *                 type: string
 *                 enum: [beginner, intermediate, advanced]
 *                 default: intermediate
 *               depositAmount:
 *                 type: number
 *                 description: Commitment deposit in ₹ (informational)
 *               visibility:
 *                 type: string
 *                 enum: [public, group_only, private]
 *                 default: public
 *               locationText:
 *                 type: string
 *                 description: Freeform location description
 *               latitude:
 *                 type: number
 *               longitude:
 *                 type: number
 *               groupId:
 *                 type: string
 *                 format: uuid
 *                 description: Group ID for group_only visibility
 *     responses:
 *       201:
 *         description: Match created successfully
 *       400:
 *         description: Invalid input
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/", requireAuth, matchWriteLimiter, createMatch);

/**
 * @swagger
 * /api/v1/matches/feed:
 *   get:
 *     summary: Get match feed for discovery (swipe-based)
 *     description: Returns matches visible to the user, excluding own matches, dismissed, and already-requested.
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: sport
 *         schema:
 *           type: string
 *         description: Filter by sport name
 *       - in: query
 *         name: skill_level
 *         schema:
 *           type: string
 *           enum: [beginner, intermediate, advanced]
 *         description: Filter by skill level
 *       - in: query
 *         name: match_type
 *         schema:
 *           type: string
 *           enum: [casual, competitive, practice]
 *         description: Filter by match type
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *           maximum: 50
 *     responses:
 *       200:
 *         description: Paginated match feed
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/feed", requireAuth, getMatchesFeed);

/**
 * @swagger
 * /api/v1/matches/my/created:
 *   get:
 *     summary: Get matches created by the authenticated user
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of created matches
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/my/created", requireAuth, getMyCreatedMatches);

/**
 * @swagger
 * /api/v1/matches/my/joined:
 *   get:
 *     summary: Get matches the user has been accepted into
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of joined matches
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/my/joined", requireAuth, getMyJoinedMatches);

/**
 * @swagger
 * /api/v1/matches/my/join-requests:
 *   get:
 *     summary: Get all join requests sent by the authenticated user
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of user's join requests with match details
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/my/join-requests", requireAuth, getMyJoinRequests);

/**
 * @swagger
 * /api/v1/matches/my/incoming-requests:
 *   get:
 *     summary: Get all join requests received across all matches created by the user
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of incoming join requests with match + requester details
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/my/incoming-requests", requireAuth, getAllIncomingJoinRequests);

/**
 * @swagger
 * /api/v1/matches/join-requests/{requestId}:
 *   patch:
 *     summary: Accept or reject a join request (match creator only)
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: requestId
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
 *             required: [action]
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [accept, reject]
 *     responses:
 *       200:
 *         description: Join request updated
 *       400:
 *         description: Invalid action or request already handled
 *       403:
 *         description: Only match creator can respond
 *       404:
 *         description: Join request not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.patch("/join-requests/:requestId", requireAuth, respondToJoinRequest);

/**
 * @swagger
 * /api/v1/matches/{matchId}:
 *   get:
 *     summary: Get match details by ID
 *     tags: [Matches]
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
 *         description: Match details with creator info
 *       404:
 *         description: Match not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:matchId", requireAuth, getMatchById);

/**
 * @swagger
 * /api/v1/matches/{matchId}:
 *   patch:
 *     summary: Update a match (creator only, partial update)
 *     tags: [Matches]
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
 *             properties:
 *               matchType:
 *                 type: string
 *                 enum: [casual, competitive, practice]
 *               matchDate:
 *                 type: string
 *                 format: date
 *               startTime:
 *                 type: string
 *               endTime:
 *                 type: string
 *               timeFlexible:
 *                 type: boolean
 *               maxPlayers:
 *                 type: integer
 *                 minimum: 1
 *               skillLevel:
 *                 type: string
 *                 enum: [beginner, intermediate, advanced]
 *               depositAmount:
 *                 type: number
 *               visibility:
 *                 type: string
 *                 enum: [public, group_only, private]
 *               locationText:
 *                 type: string
 *               latitude:
 *                 type: number
 *               longitude:
 *                 type: number
 *               groupId:
 *                 type: string
 *                 format: uuid
 *     responses:
 *       200:
 *         description: Match updated
 *       404:
 *         description: Match not found or not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.patch("/:matchId", requireAuth, updateMatch);

/**
 * @swagger
 * /api/v1/matches/{matchId}/cancel:
 *   post:
 *     summary: Cancel a match (creator only)
 *     tags: [Matches]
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
 *         description: Match cancelled
 *       400:
 *         description: Match already cancelled
 *       404:
 *         description: Match not found or not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/:matchId/cancel", requireAuth, cancelMatch);

/**
 * @swagger
 * /api/v1/matches/{matchId}/join:
 *   post:
 *     summary: Request to join a match (swipe right)
 *     tags: [Matches]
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
 *       201:
 *         description: Join request created
 *       400:
 *         description: Cannot join own match, match not open, or match full
 *       404:
 *         description: Match not found
 *       409:
 *         description: Already requested to join
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/:matchId/join", requireAuth, matchWriteLimiter, requestToJoin);

/**
 * @swagger
 * /api/v1/matches/{matchId}/join-requests:
 *   get:
 *     summary: Get all join requests for a match (creator only)
 *     tags: [Matches]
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
 *         description: List of join requests with requester info
 *       404:
 *         description: Match not found or not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:matchId/join-requests", requireAuth, getJoinRequestsForMatch);

/**
 * @swagger
 * /api/v1/matches/{matchId}/attendance:
 *   get:
 *     summary: Get the full attendance sheet for a match (creator only)
 *     description: >
 *       Every genuine participant (the match creator plus every accepted
 *       match_join_requests requester), each with their current attendance
 *       status ('attended' | 'no_show' | 'late_cancel') or null if the
 *       creator hasn't recorded one yet.
 *     tags: [Matches]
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
 *         description: Attendance sheet
 *       404:
 *         description: Match not found or not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:matchId/attendance", requireAuth, getMatchAttendance);

/**
 * @swagger
 * /api/v1/matches/{matchId}/attendance:
 *   post:
 *     summary: Record attendance for one or more participants (creator only)
 *     description: >
 *       Every submitted user must be the match creator or a requester with an
 *       accepted join request — pending/rejected requesters and unrelated
 *       users are rejected. Every entry is validated before anything is
 *       written (a single invalid entry rejects the whole request), and the
 *       writes are applied atomically. Upserts on (match_id, user_id), so
 *       calling again for an already-marked participant corrects their status.
 *     tags: [Matches]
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
 *             required: [attendance]
 *             properties:
 *               attendance:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [userId, status]
 *                   properties:
 *                     userId:
 *                       type: string
 *                       format: uuid
 *                     status:
 *                       type: string
 *                       enum: [attended, no_show, late_cancel]
 *     responses:
 *       200:
 *         description: Recorded attendance rows
 *       400:
 *         description: Empty/invalid attendance array, invalid status, or an invalid participant
 *       404:
 *         description: Match not found or not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/:matchId/attendance", requireAuth, recordMatchAttendance);

/**
 * @swagger
 * /api/v1/matches/{matchId}/mvp:
 *   get:
 *     summary: Get the current MVP for a match (Phase 6D-6 — creator-chosen player recognition, no voting)
 *     description: >
 *       Returns { mvp: null } if no MVP has been awarded yet. Visible to any
 *       authenticated user — not creator-restricted, unlike the attendance
 *       sheet.
 *     tags: [Matches]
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
 *         description: Current MVP, or null
 *       404:
 *         description: Match not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:matchId/mvp", requireAuth, getMatchMvp);

/**
 * @swagger
 * /api/v1/matches/{matchId}/mvp:
 *   put:
 *     summary: Set or change a match's MVP (creator only)
 *     description: >
 *       Upsert — one MVP per match (UNIQUE(match_id) at the DB level),
 *       calling again with a different userId changes it. The selected user
 *       must be a genuine participant (creator excluded — the creator
 *       cannot award themselves), the match must not be cancelled, must
 *       already be in the past (Asia/Kolkata business time), and the
 *       selected user's own match_attendance status must be exactly
 *       'attended' (no_show/late_cancel/no attendance record at all are all
 *       rejected). Never affects reliability, attendance, skill, matches
 *       played, groups, Discover, or matching.
 *     tags: [Matches]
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
 *             required: [userId]
 *             properties:
 *               userId:
 *                 type: string
 *                 format: uuid
 *     responses:
 *       200:
 *         description: The saved MVP
 *       400:
 *         description: Missing userId, cancelled/future match, creator self-award, non-participant, or ineligible attendance status
 *       404:
 *         description: Match not found or you are not the creator
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/:matchId/mvp", requireAuth, setMatchMvp);

/**
 * @swagger
 * /api/v1/matches/{matchId}/dismiss:
 *   post:
 *     summary: Dismiss a match from feed (swipe left)
 *     tags: [Matches]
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
 *         description: Match dismissed from feed
 *       404:
 *         description: Match not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/:matchId/dismiss", requireAuth, matchWriteLimiter, dismissMatch);

// ─── Group merge requests ──────────────────────────────────────────────────────
import {
  requestMerge,
  listMergeRequests,
  respondMerge,
} from "../controllers/matchMerge.controller.js";

/**
 * @swagger
 * /api/v1/matches/{matchId}/merge-requests:
 *   post:
 *     summary: Request to merge a group into a match
 *     description: A group admin asks the match creator to allow their group members to find and join the match. Members still need to swipe and be approved individually.
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [groupId]
 *             properties:
 *               groupId: { type: string, format: uuid }
 *               message: { type: string, description: Optional message to the creator }
 *     responses:
 *       201: { description: Merge request created }
 *       400: { description: Invalid request (not enough slots, already merged, etc.) }
 *       403: { description: Not a group admin }
 *       404: { description: Match or group not found }
 */
router.post("/:matchId/merge-requests", requireAuth, requestMerge);

/**
 * @swagger
 * /api/v1/matches/{matchId}/merge-requests:
 *   get:
 *     summary: Get merge requests for a match
 *     description: Returns all merge requests. Creator sees actionable buttons; others see read-only.
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: List of merge requests with canRespond flag }
 */
router.get("/:matchId/merge-requests", requireAuth, listMergeRequests);

/**
 * @swagger
 * /api/v1/matches/{matchId}/merge-requests/{requestId}:
 *   patch:
 *     summary: Accept or decline a merge request (creator only)
 *     tags: [Matches]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: matchId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: requestId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               action: { type: string, enum: [accept, decline] }
 *     responses:
 *       200: { description: Merge request updated }
 *       403: { description: Only match creator can respond }
 */
router.patch("/:matchId/merge-requests/:requestId", requireAuth, respondMerge);

export default router;

import express from "express";
import {
  createPlayCall,
  listIncoming,
  listOutgoing,
  getPlayCall,
  getPlayCallByConversation,
  acceptPlayCall,
  declinePlayCall,
  withdrawPlayCall,
  linkPlayCallToMatch,
} from "../controllers/playCalls.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { playCallWriteLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at /api/v1/play-calls in app.js.
const router = express.Router();

/**
 * @swagger
 * /api/v1/play-calls:
 *   post:
 *     summary: Send a Play Call (Phase P11.2 — "Slide to Play")
 *     description: >
 *       A lightweight, sport-contextual request to another player — "would
 *       you like to play?" — not a match, not a confirmed game. If the
 *       recipient already has a pending Play Call to you for the same
 *       sport, this call instead resolves that one into a mutual accepted
 *       connection (no duplicate opposite-direction requests). format is
 *       optional and, if supplied, must be one of the existing
 *       Competitive Rating format values — supplying it never implies
 *       competitive intent. Expires after 24 hours.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [recipientId, sportId]
 *             properties:
 *               recipientId:
 *                 type: string
 *                 format: uuid
 *               sportId:
 *                 type: integer
 *               format:
 *                 type: string
 *                 enum: [singles, doubles, five_a_side]
 *               contextNote:
 *                 type: string
 *                 maxLength: 280
 *     responses:
 *       201:
 *         description: Play Call created (or resolved into a mutual acceptance)
 *       400:
 *         description: Validation error
 *       403:
 *         description: User is blocked
 *       404:
 *         description: Recipient not found
 *       409:
 *         description: A pending Play Call already exists for this pair/sport
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.post("/", requireAuth, playCallWriteLimiter, createPlayCall);

/**
 * @swagger
 * /api/v1/play-calls/incoming:
 *   get:
 *     summary: List Play Calls sent to the current user
 *     description: >
 *       Includes every status, newest first. A pending call whose 24-hour
 *       window has passed is returned as 'expired' (lazy expiration — no
 *       background job exists; the transition is persisted on this read).
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Incoming Play Calls
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/incoming", requireAuth, listIncoming);

/**
 * @swagger
 * /api/v1/play-calls/outgoing:
 *   get:
 *     summary: List Play Calls sent by the current user
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Outgoing Play Calls
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/outgoing", requireAuth, listOutgoing);

/**
 * @swagger
 * /api/v1/play-calls/by-conversation/{conversationId}:
 *   get:
 *     summary: Look up the Play Call (if any) associated with a DM conversation
 *     description: >
 *       Phase P11.6 — powers the "accepted Play Call" planning context
 *       banner inside an existing DM. Returns { playCall: null } (never a
 *       404) when the conversation was never a Play Call conversation, or
 *       when the caller isn't its sender/recipient — most DMs are not
 *       Play Call conversations at all, so that is the ordinary case, not
 *       an error. Declared before /:id so "by-conversation" is never
 *       matched as a Play Call id.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: "{ playCall: {...} | null }"
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/by-conversation/:conversationId", requireAuth, getPlayCallByConversation);

/**
 * @swagger
 * /api/v1/play-calls/{id}:
 *   get:
 *     summary: Get a single Play Call (sender or recipient only)
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: The Play Call
 *       404:
 *         description: Not found, or you are not the sender/recipient
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:id", requireAuth, getPlayCall);

/**
 * @swagger
 * /api/v1/play-calls/{id}/accept:
 *   post:
 *     summary: Accept a pending Play Call (recipient only)
 *     description: >
 *       Creates or reuses exactly one DM planning conversation between the
 *       two users and notifies the sender. Never creates a match or a
 *       Competitive Rating event.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Play Call accepted
 *       403:
 *         description: You are not the recipient, or a block exists
 *       404:
 *         description: Not found
 *       409:
 *         description: No longer pending, or expired
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.post("/:id/accept", requireAuth, playCallWriteLimiter, acceptPlayCall);

/**
 * @swagger
 * /api/v1/play-calls/{id}/decline:
 *   post:
 *     summary: Decline a pending Play Call (recipient only)
 *     description: No rejection counter or negative public signal — a plain private close.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Play Call declined
 *       403:
 *         description: You are not the recipient
 *       404:
 *         description: Not found
 *       409:
 *         description: No longer pending, or expired
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.post("/:id/decline", requireAuth, playCallWriteLimiter, declinePlayCall);

/**
 * @swagger
 * /api/v1/play-calls/{id}:
 *   delete:
 *     summary: Withdraw a pending Play Call (sender only)
 *     description: >
 *       The record is never physically deleted — status becomes
 *       'withdrawn' for audit history, and the recipient's notification
 *       stops being actionable.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Play Call withdrawn
 *       403:
 *         description: You are not the sender
 *       404:
 *         description: Not found
 *       409:
 *         description: No longer pending
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.delete("/:id", requireAuth, playCallWriteLimiter, withdrawPlayCall);

/**
 * @swagger
 * /api/v1/play-calls/{id}/link-match:
 *   put:
 *     summary: Link an accepted Play Call to a match the caller just created (Phase P11.7)
 *     description: >
 *       Purely informational bookkeeping — never creates a match, never
 *       adds participants, never affects attendance/MVP/Competitive
 *       Rating. The match must already exist (via the normal, unmodified
 *       POST /matches flow) and the caller must be both a participant of
 *       the Play Call and the match's creator. Idempotent for the same
 *       matchId; rejects linking a different match once one is already
 *       set — a linked match is never silently replaced.
 *     tags: [Play Calls]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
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
 *             required: [matchId]
 *             properties:
 *               matchId:
 *                 type: string
 *                 format: uuid
 *     responses:
 *       200:
 *         description: Play Call linked to the match
 *       400:
 *         description: Validation error, or the match is cancelled
 *       403:
 *         description: Not a Play Call participant, or not the match creator
 *       404:
 *         description: Play Call or match not found
 *       409:
 *         description: Play Call not accepted, or already linked to a different match
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/:id/link-match", requireAuth, playCallWriteLimiter, linkPlayCallToMatch);

export default router;

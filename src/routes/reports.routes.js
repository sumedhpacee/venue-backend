import express from "express";
import { createReport } from "../controllers/reports.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { reportWriteLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at /api/v1/reports in app.js. Minimal report foundation for P2P
// (Phase P11.8) — not a moderation system, see user_reports migration.
const router = express.Router();

/**
 * @swagger
 * /api/v1/reports:
 *   post:
 *     summary: Report a user
 *     description: >
 *       Minimal V1 — every report is created 'open'; there is no
 *       user-facing status-management endpoint yet. Reporting never
 *       blocks the reported user — those remain two separate actions
 *       (see POST /api/v1/users/{userId}/block). The same reporter
 *       cannot file two open reports against the same user for the same
 *       context (spam protection, not a one-report-ever limit — a new
 *       context, or a resolved prior report, allows a fresh one).
 *     tags: [Safety]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reportedUserId, reason]
 *             properties:
 *               reportedUserId:
 *                 type: string
 *                 format: uuid
 *               reason:
 *                 type: string
 *                 enum: [harassment, spam, inappropriate_behavior, impersonation, scam, other]
 *               details:
 *                 type: string
 *                 maxLength: 1000
 *               contextType:
 *                 type: string
 *                 enum: [profile, play_call, chat]
 *               contextId:
 *                 type: string
 *                 format: uuid
 *     responses:
 *       201:
 *         description: Report submitted
 *       400:
 *         description: Validation error
 *       404:
 *         description: Reported user not found
 *       409:
 *         description: You already have an open report for this
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.post("/", requireAuth, reportWriteLimiter, createReport);

export default router;

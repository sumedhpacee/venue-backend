import express from "express";
import { blockUser, unblockUser, blockStatus } from "../controllers/blocks.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { blockWriteLimiter } from "../middleware/rateLimit.middleware.js";

// Mounted at /api/v1/users in app.js. Minimal safety foundation for P2P
// (Phase P11.2) — not a full moderation system, see user_blocks migration.
const router = express.Router();

/**
 * @swagger
 * /api/v1/users/{userId}/block:
 *   post:
 *     summary: Block a user
 *     description: >
 *       Idempotent — blocking an already-blocked user is a no-op. Also
 *       resolves any pending Play Calls between the two users: the
 *       blocker's own outgoing pending call becomes withdrawn, an incoming
 *       pending call from the now-blocked user becomes declined. No
 *       historical record (accepted/declined/withdrawn/expired) is ever
 *       modified or deleted.
 *     tags: [Safety]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       201:
 *         description: User blocked
 *       400:
 *         description: Cannot block yourself
 *       404:
 *         description: User not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/:userId/block", requireAuth, blockWriteLimiter, blockUser);

/**
 * @swagger
 * /api/v1/users/{userId}/block:
 *   delete:
 *     summary: Unblock a user
 *     description: >
 *       Does not resurrect any Play Call that was auto-resolved while
 *       blocked — those stay withdrawn/declined, a fresh Play Call can be
 *       sent normally afterward.
 *     tags: [Safety]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: User unblocked
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/:userId/block", requireAuth, blockWriteLimiter, unblockUser);

/**
 * @swagger
 * /api/v1/users/{userId}/block-status:
 *   get:
 *     summary: Get block status between the caller and another user (both directions)
 *     tags: [Safety]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: "{ blockedByMe: boolean, blockedMe: boolean }"
 *       404:
 *         description: User not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/:userId/block-status", requireAuth, blockStatus);

export default router;

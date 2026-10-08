import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { createGroup, getMyGroups, addMember } from "../controllers/groups.controller.js";

const router = Router();

router.use(requireAuth);

/**
 * @swagger
 * /api/v1/groups:
 *   post:
 *     summary: Create a sport squad (group) with a linked group chat
 *     tags: [Groups]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string }
 *               sportName: { type: string }
 *               description: { type: string }
 *               avatarColor: { type: string }
 *     responses:
 *       201: { description: Group created }
 *       400: { description: Missing name }
 *       401: { description: Missing or invalid token }
 *       500: { description: Server error }
 */
router.post("/", createGroup);

/**
 * @swagger
 * /api/v1/groups/mine:
 *   get:
 *     summary: List groups the authenticated user belongs to
 *     tags: [Groups]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Array of groups }
 *       401: { description: Missing or invalid token }
 *       500: { description: Server error }
 */
router.get("/mine", getMyGroups);

/**
 * @swagger
 * /api/v1/groups/{groupId}/members:
 *   post:
 *     summary: Add a connected user to a group (member-only, must be connected)
 *     tags: [Groups]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId]
 *             properties:
 *               userId: { type: string, format: uuid }
 *     responses:
 *       201: { description: Member added }
 *       200: { description: Already a member }
 *       400: { description: Missing userId / self-add / group full }
 *       403: { description: Not a member or not connected }
 *       404: { description: Group or user not found }
 *       401: { description: Missing or invalid token }
 *       500: { description: Server error }
 */
router.post("/:groupId/members", addMember);

export default router;

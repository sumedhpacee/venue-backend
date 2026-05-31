import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getOrCreateConversation,
  listConversations,
  getMessages,
  sendMessageRest,
  markRead,
  createGroup,
  searchUsers,
} from "../controllers/chat.controller.js";

const router = Router();

router.use(requireAuth);

/**
 * @swagger
 * /api/v1/chat/users/search:
 *   get:
 *     summary: Search users to start a conversation with
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *         description: Search query (name or email)
 *     responses:
 *       200:
 *         description: Array of matching users
 *       400:
 *         description: Missing search query
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/users/search", searchUsers);

/**
 * @swagger
 * /api/v1/chat/conversations:
 *   post:
 *     summary: Get or create a direct conversation with another user
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [participantId]
 *             properties:
 *               participantId:
 *                 type: integer
 *                 description: User ID of the other participant
 *     responses:
 *       200:
 *         description: Existing conversation returned
 *       201:
 *         description: New conversation created
 *       400:
 *         description: Missing participantId
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/conversations", getOrCreateConversation);

/**
 * @swagger
 * /api/v1/chat/conversations:
 *   get:
 *     summary: List all conversations for the authenticated user
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of conversations with last message preview
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/conversations", listConversations);

/**
 * @swagger
 * /api/v1/chat/conversations/group:
 *   post:
 *     summary: Create a new group conversation
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, participantIds]
 *             properties:
 *               name:
 *                 type: string
 *                 description: Group name
 *               participantIds:
 *                 type: array
 *                 items:
 *                   type: integer
 *                 description: Array of user IDs to add to the group
 *     responses:
 *       201:
 *         description: Group conversation created
 *       400:
 *         description: Missing name or participants
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/conversations/group", createGroup);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/messages:
 *   get:
 *     summary: Get messages in a conversation
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: before
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Cursor for pagination — fetch messages before this timestamp
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Array of messages
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Not a participant in this conversation
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Server error
 */
router.get("/conversations/:conversationId/messages", getMessages);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/messages:
 *   post:
 *     summary: Send a message to a conversation (REST fallback)
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [content]
 *             properties:
 *               content:
 *                 type: string
 *     responses:
 *       201:
 *         description: Message sent
 *       400:
 *         description: Missing content
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Not a participant in this conversation
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Server error
 */
router.post("/conversations/:conversationId/messages", sendMessageRest);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/read:
 *   patch:
 *     summary: Mark all messages in a conversation as read
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Messages marked as read
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Not a participant in this conversation
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Server error
 */
router.patch("/conversations/:conversationId/read", markRead);

export default router;

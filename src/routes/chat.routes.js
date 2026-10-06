import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { chatMessageLimiter } from "../middleware/rateLimit.middleware.js";
import {
  getOrCreateConversation,
  listConversations,
  searchConversations,
  getMessages,
  sendMessageRest,
  markRead,
  searchUsers,
  addParticipant,
  getConversationDetails,
  updateConversation,
  createGroupConversation,
  removeParticipant,
} from "../controllers/chat.controller.js";
import {
  getInviteLink,
  generateInviteLink,
  revokeInviteLink,
  previewLink,
  joinViaLink,
} from "../controllers/inviteLink.controller.js";

const router = Router();

router.use(requireAuth);

/**
 * @swagger
 * /api/v1/chat/users/search:
 *   get:
 *     summary: Search connections by name or email
 *     description: Returns users from the authenticated user's connections list matching the query.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: false
 *         schema:
 *           type: string
 *         description: Search query (name or email). Returns all connections when omitted.
 *     responses:
 *       200:
 *         description: Array of matching users
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 users:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:         { type: string, format: uuid }
 *                       displayName: { type: string }
 *                       photoUrl:   { type: string, nullable: true }
 *                       email:      { type: string }
 *                       city:       { type: string, nullable: true }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/users/search", searchUsers);

/**
 * @swagger
 * /api/v1/chat/conversations/group:
 *   post:
 *     summary: Create a named group conversation
 *     description: Creates a new group chat with the authenticated user as the creator/admin and adds the specified participants. Use this for standalone groups — match groups are created automatically on match creation.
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
 *                 maxLength: 60
 *                 description: Display name for the group
 *               participantIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *                 minItems: 1
 *                 description: User IDs to add (creator is added automatically)
 *               avatarColor:
 *                 type: string
 *                 description: Hex colour string for the group avatar (default "#6366f1")
 *     responses:
 *       201:
 *         description: Group created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 conversation:
 *                   type: object
 *                   properties:
 *                     id: { type: string, format: uuid }
 *       400:
 *         description: Missing name or participantIds
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/conversations/group", createGroupConversation);

/**
 * @swagger
 * /api/v1/chat/conversations:
 *   post:
 *     summary: Get or create a direct (DM) conversation
 *     description: Returns the existing DM conversation with the recipient, or creates one if it doesn't exist.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [recipientId]
 *             properties:
 *               recipientId:
 *                 type: string
 *                 format: uuid
 *                 description: User ID of the other participant
 *     responses:
 *       201:
 *         description: Conversation ID returned (new or existing)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 conversation:
 *                   type: object
 *                   properties:
 *                     id: { type: string, format: uuid }
 *       400:
 *         description: Missing recipientId or attempted self-DM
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
 *     description: Returns DMs and group chats sorted by most recent message. Includes unread count, last message preview, and member count.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of conversations
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 conversations:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:               { type: string, format: uuid }
 *                       type:             { type: string, enum: [dm, group] }
 *                       name:             { type: string, nullable: true }
 *                       avatarColor:      { type: string }
 *                       matchId:          { type: string, format: uuid, nullable: true }
 *                       lastMessage:      { type: string, nullable: true }
 *                       lastMessageAt:    { type: string, format: date-time, nullable: true }
 *                       memberCount:      { type: integer }
 *                       unreadCount:      { type: integer }
 *                       otherUser:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:          { type: string, format: uuid }
 *                           displayName: { type: string }
 *                           photoUrl:    { type: string, nullable: true }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/conversations", listConversations);

/**
 * @swagger
 * /api/v1/chat/conversations/search:
 *   get:
 *     summary: Search the caller's conversations by participant or group name
 *     tags: [Chat]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Search term (min 2 chars; shorter returns empty)
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20 }
 *       - in: query
 *         name: offset
 *         schema: { type: integer, default: 0 }
 *     responses:
 *       200:
 *         description: Matching conversations (same shape as the list) + pagination
 */
router.get("/conversations/search", searchConversations);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/details:
 *   get:
 *     summary: Get conversation details and participant list
 *     description: Returns full conversation metadata plus a list of all participants with profile info. Only accessible by current participants.
 *     tags: [Chat]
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
 *         description: Conversation details with participants
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 conversation:
 *                   type: object
 *                   properties:
 *                     id:           { type: string, format: uuid }
 *                     type:         { type: string, enum: [dm, group] }
 *                     name:         { type: string, nullable: true }
 *                     avatarColor:  { type: string }
 *                     matchId:      { type: string, format: uuid, nullable: true }
 *                     createdBy:    { type: string, format: uuid, nullable: true }
 *                     createdAt:    { type: string, format: date-time }
 *                     participants:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:          { type: string, format: uuid }
 *                           displayName: { type: string }
 *                           photoUrl:    { type: string, nullable: true }
 *                           skillLevel:  { type: string, nullable: true }
 *                           city:        { type: string, nullable: true }
 *                           joinedAt:    { type: string, format: date-time }
 *       403:
 *         description: Not a participant
 *       404:
 *         description: Conversation not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/conversations/:conversationId/details", getConversationDetails);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}:
 *   patch:
 *     summary: Update a group conversation (creator only)
 *     description: Rename a group and/or change its avatar colour. Only the creator can perform this action.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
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
 *               name:
 *                 type: string
 *                 maxLength: 60
 *                 description: New group name
 *               avatarColor:
 *                 type: string
 *                 description: Hex colour string for the group avatar
 *     responses:
 *       200:
 *         description: Updated conversation metadata
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 conversation:
 *                   type: object
 *                   properties:
 *                     id:          { type: string, format: uuid }
 *                     name:        { type: string }
 *                     avatarColor: { type: string }
 *       400:
 *         description: No fields to update or not a group conversation
 *       403:
 *         description: Only the group creator can edit group details
 *       404:
 *         description: Conversation not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.patch("/conversations/:conversationId", updateConversation);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/messages:
 *   get:
 *     summary: Get messages in a conversation
 *     description: Returns messages newest-first. Use the `before` cursor for pagination.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: before
 *         required: false
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Cursor — fetch messages before this ISO timestamp
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           default: 50
 *           minimum: 1
 *           maximum: 100
 *     responses:
 *       200:
 *         description: Array of messages (newest first)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 messages:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:             { type: string, format: uuid }
 *                       conversationId: { type: string, format: uuid }
 *                       senderId:       { type: string, format: uuid }
 *                       content:        { type: string }
 *                       createdAt:      { type: string, format: date-time }
 *                       senderName:     { type: string }
 *                       senderPhoto:    { type: string, nullable: true }
 *       400:
 *         description: Invalid limit value
 *       403:
 *         description: Not a participant
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/conversations/:conversationId/messages", getMessages);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/messages:
 *   post:
 *     summary: Send a message (REST fallback)
 *     description: Send a message via REST. Prefer the Socket.IO `send_message` event for real-time delivery. This endpoint is used as a fallback when the socket is unavailable.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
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
 *             required: [content]
 *             properties:
 *               content:
 *                 type: string
 *                 description: Message text
 *     responses:
 *       201:
 *         description: Message sent
 *       400:
 *         description: Missing content
 *       403:
 *         description: Not a participant
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/conversations/:conversationId/messages", chatMessageLimiter, sendMessageRest);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/read:
 *   patch:
 *     summary: Mark all messages in a conversation as read
 *     description: Updates the read receipt for the authenticated user, resetting the unread badge for this conversation.
 *     tags: [Chat]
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
 *         description: "{ ok: true }"
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.patch("/conversations/:conversationId/read", markRead);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/participants:
 *   post:
 *     summary: Add a user to a group conversation
 *     description: Any current participant can add another user to a group conversation (e.g. a match or squad chat). Cannot be used on DMs.
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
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
 *                 description: The user to add to the conversation
 *     responses:
 *       201:
 *         description: Participant added successfully
 *       200:
 *         description: User is already a participant
 *       400:
 *         description: Missing userId or not a group conversation
 *       403:
 *         description: Requester is not a participant
 *       404:
 *         description: Conversation or user not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/conversations/:conversationId/participants", addParticipant);

/**
 * @swagger
 * /api/v1/chat/conversations/{conversationId}/participants/{userId}:
 *   delete:
 *     summary: Remove a participant or leave a group
 *     description: |
 *       Two modes depending on `userId`:
 *       - **Leave group** — set `userId` to your own ID. Any participant can do this.
 *       - **Remove participant** — set `userId` to another member's ID. Creator only.
 *       The creator cannot remove themselves (use leave with admin transfer instead).
 *     tags: [Chat]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: conversationId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: userId
 *         required: true
 *         schema: { type: string, format: uuid }
 *         description: The user to remove (use your own ID to leave)
 *     responses:
 *       200:
 *         description: "{ ok: true }"
 *       400:
 *         description: Not a group or creator trying to leave without transferring admin
 *       403:
 *         description: Not the creator (when removing someone else)
 *       404:
 *         description: Conversation or target user not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/conversations/:conversationId/participants/:userId", removeParticipant);

// ─── Invite links ─────────────────────────────────────────────────────────────

/** GET /conversations/:id/invite-link — get current active link */
router.get("/conversations/:conversationId/invite-link", getInviteLink);

/** POST /conversations/:id/invite-link — generate new link (creator only) */
router.post("/conversations/:conversationId/invite-link", generateInviteLink);

/** DELETE /conversations/:id/invite-link — revoke all active links (creator only) */
router.delete("/conversations/:conversationId/invite-link", revokeInviteLink);

/** GET /invite/:token — preview group info before joining */
router.get("/invite/:token", previewLink);

/** POST /invite/:token/join — join via invite link */
router.post("/invite/:token/join", joinViaLink);

export default router;

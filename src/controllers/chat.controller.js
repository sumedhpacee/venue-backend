import {
  getOrCreateDmConversation,
  getUserConversationsEnhanced,
  searchUserConversations,
  getConversationMessages,
  isConversationParticipant,
  sendMessage,
  markConversationRead,
  searchConnections as searchConnectionsService,
  addParticipantToConversation as addParticipantService,
  getConversationDetails as getConversationDetailsService,
  updateConversation as updateConversationService,
  createGroupConversation as createGroupConversationService,
  removeParticipantFromConversation as removeParticipantService,
} from "../services/chat.service.js";
import { parseSearchParams } from "../utils/chatSearchParams.js";
import { getIO } from "../config/socket.js";

export const getOrCreateConversation = async (req, res) => {
  try {
    const { recipientId } = req.body;
    const userId = req.userId;
    if (!recipientId) return res.status(400).json({ error: "recipientId is required" });
    if (userId === recipientId) return res.status(400).json({ error: "Cannot DM yourself" });
    const conversationId = await getOrCreateDmConversation(userId, recipientId);
    return res.status(201).json({ conversation: { id: conversationId } });
  } catch (err) {
    console.error("getOrCreateConversation error:", err);
    return res.status(500).json({ error: err.message || "Failed to get or create conversation" });
  }
};

export const listConversations = async (req, res) => {
  try {
    const userId = req.userId;
    const conversations = await getUserConversationsEnhanced(userId);
    return res.json({ conversations });
  } catch (err) {
    console.error("listConversations error:", err);
    return res.status(500).json({ error: err.message || "Failed to list conversations" });
  }
};

export const searchConversations = async (req, res) => {
  try {
    const { q, limit, offset, tooShort } = parseSearchParams(req.query);
    if (tooShort) {
      return res.json({ conversations: [], pagination: { hasMore: false } });
    }
    const { conversations, hasMore } = await searchUserConversations(req.userId, q, limit, offset);
    return res.json({ conversations, pagination: { hasMore } });
  } catch (err) {
    console.error("searchConversations error:", err);
    return res.status(500).json({ error: err.message || "Failed to search conversations" });
  }
};

export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { limit, before } = req.query;
    const userId = req.userId;
    const isParticipant = await isConversationParticipant(conversationId, userId);
    if (!isParticipant) return res.status(403).json({ error: "Not a participant" });
    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return res.status(400).json({ error: "limit must be 1-100" });
    }
    const messages = await getConversationMessages(conversationId, parsedLimit, before || null);
    return res.json({ messages });
  } catch (err) {
    console.error("getMessages error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch messages" });
  }
};

export const sendMessageRest = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { content } = req.body;
    const userId = req.userId;
    if (!content?.trim()) return res.status(400).json({ error: "content is required" });
    const result = await sendMessage(conversationId, userId, content);
    if (!result) return res.status(403).json({ error: "Not a participant" });
    const io = getIO();
    if (io) {
      for (const participantId of result.participantIds) {
        io.to(`user:${participantId}`).emit("new_message", result.message);
      }
    }
    return res.status(201).json({ message: result.message });
  } catch (err) {
    console.error("sendMessageRest error:", err);
    return res.status(500).json({ error: err.message || "Failed to send message" });
  }
};

export const markRead = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const userId = req.userId;
    await markConversationRead(conversationId, userId);
    return res.json({ ok: true });
  } catch (err) {
    console.error("markRead error:", err);
    return res.status(500).json({ error: err.message || "Failed to mark as read" });
  }
};

export const searchUsers = async (req, res) => {
  const { q } = req.query;
  try {
    const users = await searchConnectionsService(req.userId, q, 20);
    res.json({ users });
  } catch (err) {
    console.error("Search connections error:", err);
    res.status(500).json({ error: "Failed to search connections" });
  }
};

const ADD_PARTICIPANT_ERROR_MAP = {
  CONVERSATION_NOT_FOUND: { status: 404, message: "Conversation not found" },
  NOT_GROUP_CONVERSATION: {
    status: 400,
    message: "Can only add participants to group conversations",
  },
  CANNOT_ADD_SELF: { status: 400, message: "You cannot add yourself" },
  NOT_A_PARTICIPANT: { status: 403, message: "You must be a participant to add others" },
  USER_NOT_FOUND: { status: 404, message: "User not found" },
};

export const addParticipant = async (req, res) => {
  const { conversationId } = req.params;
  const { userId } = req.body;

  if (!userId) return res.status(400).json({ error: "userId is required" });

  try {
    const result = await addParticipantService(conversationId, req.userId, userId);
    if (result.alreadyMember) {
      return res.status(200).json({ alreadyMember: true });
    }
    return res.status(201).json(result);
  } catch (err) {
    const mapped = ADD_PARTICIPANT_ERROR_MAP[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    console.error("addParticipant error:", err);
    return res.status(500).json({ error: "Failed to add participant" });
  }
};

/**
 * GET /conversations/:conversationId/details
 * Returns conversation metadata + full participant list.
 * Only accessible by participants.
 */
export const getConversationDetails = async (req, res) => {
  const { conversationId } = req.params;
  try {
    const details = await getConversationDetailsService(conversationId, req.userId);
    return res.json({ conversation: details });
  } catch (err) {
    if (err.message === "NOT_A_PARTICIPANT")
      return res.status(403).json({ error: "Not a participant" });
    if (err.message === "CONVERSATION_NOT_FOUND")
      return res.status(404).json({ error: "Conversation not found" });
    console.error("getConversationDetails error:", err);
    return res.status(500).json({ error: "Failed to fetch conversation details" });
  }
};

/**
 * PATCH /conversations/:conversationId
 * Update group name and/or avatar colour. Creator only.
 * Body: { name?, avatarColor? }
 */
export const updateConversation = async (req, res) => {
  const { conversationId } = req.params;
  const { name, avatarColor } = req.body;

  if (!name && !avatarColor) {
    return res.status(400).json({ error: "Provide at least one of: name, avatarColor" });
  }

  try {
    const updated = await updateConversationService(conversationId, req.userId, {
      name,
      avatarColor,
    });
    return res.json({ conversation: updated });
  } catch (err) {
    const map = {
      CONVERSATION_NOT_FOUND: { status: 404, message: "Conversation not found" },
      NOT_GROUP_CONVERSATION: { status: 400, message: "Only group conversations can be updated" },
      NOT_CREATOR: { status: 403, message: "Only the group creator can edit group details" },
    };
    const mapped = map[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    console.error("updateConversation error:", err);
    return res.status(500).json({ error: "Failed to update conversation" });
  }
};

/**
 * POST /conversations/group
 * Create a named group conversation with initial members.
 * Body: { name, participantIds[], avatarColor? }
 */
export const createGroupConversation = async (req, res) => {
  const { name, participantIds, avatarColor } = req.body;

  if (!name?.trim()) {
    return res.status(400).json({ error: "name is required" });
  }
  if (!Array.isArray(participantIds) || participantIds.length === 0) {
    return res.status(400).json({ error: "participantIds must be a non-empty array" });
  }

  try {
    const conversationId = await createGroupConversationService(
      name.trim(),
      avatarColor || "#6366f1",
      req.userId,
      participantIds,
    );
    return res.status(201).json({ conversation: { id: conversationId } });
  } catch (err) {
    console.error("createGroupConversation error:", err);
    return res.status(500).json({ error: err.message || "Failed to create group" });
  }
};

/**
 * DELETE /conversations/:conversationId/participants/:userId
 *
 * Two modes:
 *  - userId === caller  → leave group (any participant)
 *  - userId !== caller  → remove participant (creator only)
 */
export const removeParticipant = async (req, res) => {
  const { conversationId, userId: targetUserId } = req.params;

  try {
    await removeParticipantService(conversationId, req.userId, targetUserId);
    return res.json({ ok: true });
  } catch (err) {
    const map = {
      CONVERSATION_NOT_FOUND: { status: 404, message: "Conversation not found" },
      NOT_GROUP_CONVERSATION: { status: 400, message: "Only group conversations support this" },
      NOT_CREATOR: { status: 403, message: "Only the group creator can remove others" },
      CREATOR_CANNOT_LEAVE: { status: 400, message: "Transfer admin before leaving" },
      NOT_A_PARTICIPANT: { status: 403, message: "You are not a participant" },
      TARGET_NOT_A_PARTICIPANT: { status: 404, message: "User is not in this group" },
    };
    const mapped = map[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    console.error("removeParticipant error:", err);
    return res.status(500).json({ error: "Failed to remove participant" });
  }
};

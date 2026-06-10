import {
  getOrCreateDmConversation,
  getUserConversationsEnhanced,
  getConversationMessages,
  isConversationParticipant,
  sendMessage,
  markConversationRead,
  searchUsers as searchUsersService,
  addParticipantToConversation as addParticipantService,
} from "../services/chat.service.js";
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
  try {
    const { q } = req.query;
    const userId = req.userId;
    if (!q?.trim()) return res.status(400).json({ error: "q query param is required" });
    const users = await searchUsersService(q.trim(), userId);
    return res.json({ users });
  } catch (err) {
    console.error("searchUsers error:", err);
    return res.status(500).json({ error: err.message || "Search failed" });
  }
};

const ADD_PARTICIPANT_ERROR_MAP = {
  CONVERSATION_NOT_FOUND: { status: 404, message: "Conversation not found" },
  NOT_GROUP_CONVERSATION: { status: 400, message: "Can only add participants to group conversations" },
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

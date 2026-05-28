import {
  getOrCreateDmConversation,
  getUserConversations,
  getConversationMessages,
  isConversationParticipant,
} from "../services/chat.service.js";

export const getOrCreateConversation = async (req, res) => {
  try {
    const { userId, recipientId } = req.body;
    if (!userId || !recipientId) {
      return res.status(400).json({ error: "userId and recipientId are required" });
    }
    if (userId === recipientId) {
      return res.status(400).json({ error: "Cannot create a conversation with yourself" });
    }

    const conversationId = await getOrCreateDmConversation(userId, recipientId);
    return res.status(201).json({ conversation: { id: conversationId } });
  } catch (err) {
    console.error("getOrCreateConversation error:", err);
    return res.status(500).json({ error: err.message || "Failed to get or create conversation" });
  }
};

export const listConversations = async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) {
      return res.status(400).json({ error: "userId query param is required" });
    }

    const conversations = await getUserConversations(userId);
    return res.json({ conversations });
  } catch (err) {
    console.error("listConversations error:", err);
    return res.status(500).json({ error: err.message || "Failed to list conversations" });
  }
};

export const getMessages = async (req, res) => {
  try {
    const { conversationId } = req.params;
    const { userId, limit, before } = req.query;

    if (!userId) {
      return res.status(400).json({ error: "userId query param is required" });
    }

    const isParticipant = await isConversationParticipant(conversationId, userId);
    if (!isParticipant) {
      return res.status(403).json({ error: "Not a participant of this conversation" });
    }

    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    if (!Number.isFinite(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return res.status(400).json({ error: "limit must be between 1 and 100" });
    }

    const messages = await getConversationMessages(conversationId, parsedLimit, before || null);
    return res.json({ messages });
  } catch (err) {
    console.error("getMessages error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch messages" });
  }
};

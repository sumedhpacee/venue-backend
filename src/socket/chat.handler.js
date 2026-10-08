import { saveMessageIfParticipant, isConversationParticipant } from "../services/chat.service.js";

export const registerChatHandlers = (io, socket) => {
  const { userId } = socket;

  // ── Send message ────────────────────────────────────────────────────────────
  socket.on("send_message", async ({ conversationId, content }, callback) => {
    if (!conversationId || !content?.trim()) {
      if (typeof callback === "function")
        callback({ error: "conversationId and content are required" });
      return socket.emit("error", { error: "conversationId and content are required" });
    }
    try {
      const result = await saveMessageIfParticipant(conversationId, userId, content.trim());
      if (!result) {
        if (typeof callback === "function") callback({ error: "Not a participant" });
        return socket.emit("error", { error: "Not a participant" });
      }

      if (typeof callback === "function") callback({ success: true, message: result.message });

      for (const participantId of result.participantIds) {
        io.to(`user:${participantId}`).emit("new_message", result.message);
      }
    } catch (err) {
      console.error("send_message error:", err);
      if (typeof callback === "function") callback({ error: "Failed to send message" });
      socket.emit("error", { error: "Failed to send message" });
    }
  });

  // ── Typing indicators ────────────────────────────────────────────────────────
  socket.on("typing_start", async ({ conversationId }) => {
    if (!conversationId) return;
    try {
      const isParticipant = await isConversationParticipant(conversationId, userId);
      if (!isParticipant) return;
      socket.to(`conv:${conversationId}`).emit("user_typing", { conversationId, userId });
    } catch (err) {
      console.error("typing_start error:", err);
    }
  });

  socket.on("typing_stop", ({ conversationId }) => {
    if (!conversationId) return;
    socket.to(`conv:${conversationId}`).emit("user_stopped_typing", { conversationId, userId });
  });

  // ── Join/leave conversation rooms (for typing broadcasts) ────────────────────
  // Verify membership before joining — otherwise anyone who knows/guesses a
  // conversationId could join its room and observe typing activity (existence
  // of the conversation + who's typing) for a conversation they're not in.
  socket.on("join_conversation", async ({ conversationId }) => {
    if (!conversationId) return;
    try {
      const isParticipant = await isConversationParticipant(conversationId, userId);
      if (!isParticipant) return;
      socket.join(`conv:${conversationId}`);
    } catch (err) {
      console.error("join_conversation error:", err);
    }
  });

  socket.on("leave_conversation", ({ conversationId }) => {
    if (conversationId) socket.leave(`conv:${conversationId}`);
  });
};

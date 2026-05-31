import { saveMessageIfParticipant, isConversationParticipant } from "../services/chat.service.js";

export const registerChatHandlers = (io, socket) => {
  const { userId } = socket;

  // ── Send message ────────────────────────────────────────────────────────────
  socket.on("send_message", async ({ conversationId, content }) => {
    if (!conversationId || !content?.trim()) {
      return socket.emit("error", { error: "conversationId and content are required" });
    }
    try {
      const result = await saveMessageIfParticipant(conversationId, userId, content.trim());
      if (!result) return socket.emit("error", { error: "Not a participant" });
      for (const participantId of result.participantIds) {
        io.to(`user:${participantId}`).emit("new_message", result.message);
      }
    } catch (err) {
      console.error("send_message error:", err);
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
  socket.on("join_conversation", ({ conversationId }) => {
    if (conversationId) socket.join(`conv:${conversationId}`);
  });

  socket.on("leave_conversation", ({ conversationId }) => {
    if (conversationId) socket.leave(`conv:${conversationId}`);
  });
};

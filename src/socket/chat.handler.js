import { saveMessageIfParticipant } from "../services/chat.service.js";

export const registerChatHandlers = (io, socket) => {
  const { userId } = socket;

  socket.on("send_message", async ({ conversationId, content }) => {
    if (!conversationId || !content?.trim()) {
      return socket.emit("error", { error: "conversationId and content are required" });
    }

    try {
      const result = await saveMessageIfParticipant(conversationId, userId, content.trim());

      if (!result) {
        return socket.emit("error", { error: "Not a participant of this conversation" });
      }

      for (const participantId of result.participantIds) {
        io.to(`user:${participantId}`).emit("new_message", result.message);
      }
    } catch (err) {
      console.error("send_message handler error:", err);
      socket.emit("error", { error: "Failed to send message" });
    }
  });
};

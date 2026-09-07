import { Server } from "socket.io";
import { registerChatHandlers } from "../socket/chat.handler.js";
import { registerMatchHandlers } from "../socket/match.handler.js";
import { verifyFirebaseIdToken } from "./firebase-admin.js";
import { getUserIdByFirebaseUid } from "../services/auth.service.js";
import { checkOrigin } from "./corsOrigins.js";

let io;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: checkOrigin,
      credentials: true,
    },
  });

  // Authenticate every socket with a Firebase ID token — NEVER trust a raw
  // client-supplied userId. Without this, any client could connect as any user
  // by sending an arbitrary id, then read their messages and send as them.
  // socket.userId is resolved server-side to the internal users.id UUID.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Authentication token required"));

    try {
      const decoded = await verifyFirebaseIdToken(token);
      const userId = await getUserIdByFirebaseUid(decoded.uid);
      if (!userId) return next(new Error("User not found"));

      socket.userId = userId;
      socket.firebaseUid = decoded.uid;
      next();
    } catch (err) {
      console.error("Socket auth error:", err.message);
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    // Scoped to this one connection, not the whole process: a setup failure
    // here is isolated to this socket, so we log and drop only it rather
    // than letting an unhandled throw take down the server for every other
    // connected client.
    try {
      socket.join(`user:${socket.userId}`);
      registerChatHandlers(io, socket);
      registerMatchHandlers(io, socket);
    } catch (err) {
      console.error(`Socket connection setup error (user ${socket.userId}):`, err.message);
      socket.disconnect(true);
    }
  });

  return io;
};

export const getIO = () => io;

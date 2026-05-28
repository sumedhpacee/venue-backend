import { Server } from "socket.io";
import { verifyFirebaseIdToken } from "./firebase-admin.js";
import { getUserIdByFirebaseUid } from "../services/auth.service.js";
import { registerChatHandlers } from "../socket/chat.handler.js";

let io;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: [
        "http://localhost:3000",
        "http://localhost:5000",
        "https://pacee.in",
        "https://www.pacee.in",
      ],
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("No auth token provided"));

    try {
      const decoded = await verifyFirebaseIdToken(token);
      const userId = await getUserIdByFirebaseUid(decoded.uid);
      if (!userId) return next(new Error("User not found"));
      socket.userId = userId;
      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.userId}`);

    registerChatHandlers(io, socket);
  });

  return io;
};

export const getIO = () => io;

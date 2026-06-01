import { Server } from "socket.io";
import { registerChatHandlers } from "../socket/chat.handler.js";
import { registerMatchHandlers } from "../socket/match.handler.js";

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

  io.use((socket, next) => {
    const userId = socket.handshake.auth?.userId;
    if (!userId) return next(new Error("userId is required"));
    socket.userId = userId;
    next();
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.userId}`);
    registerChatHandlers(io, socket);
    registerMatchHandlers(io, socket);
  });

  return io;
};

export const getIO = () => io;

import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getOrCreateConversation,
  listConversations,
  getMessages,
  sendMessageRest,
  markRead,
  createGroup,
  searchUsers,
} from "../controllers/chat.controller.js";

const router = Router();

// All chat routes require a valid Firebase ID token
router.use(requireAuth);

router.get("/users/search", searchUsers);
router.post("/conversations", getOrCreateConversation);
router.get("/conversations", listConversations);
router.post("/conversations/group", createGroup);
router.get("/conversations/:conversationId/messages", getMessages);
router.post("/conversations/:conversationId/messages", sendMessageRest);
router.patch("/conversations/:conversationId/read", markRead);

export default router;

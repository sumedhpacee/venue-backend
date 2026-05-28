import { Router } from "express";
import {
  getOrCreateConversation,
  listConversations,
  getMessages,
} from "../controllers/chat.controller.js";

const router = Router();

router.post("/conversations", getOrCreateConversation);
router.get("/conversations", listConversations);
router.get("/conversations/:conversationId/messages", getMessages);

export default router;

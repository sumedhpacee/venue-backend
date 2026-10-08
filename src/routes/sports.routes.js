import express from "express";
import { getSports } from "../controllers/sports.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();
router.get("/", requireAuth, getSports);
export default router;

import express from "express";
import {
  syncUser,
  lookupEmail,
  checkPhone,
  updateStep,
  completeOnboarding,
  savePhone,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public routes (no auth required)
router.post("/sync", syncUser);
router.post("/lookup-email", lookupEmail);
router.post("/check-phone", checkPhone);

// Protected routes (require valid Firebase token)
router.post("/update-step", requireAuth, updateStep);
router.post("/complete-onboarding", requireAuth, completeOnboarding);
router.post("/save-phone", requireAuth, savePhone);

export default router;

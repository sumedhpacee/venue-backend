import express from "express";
import {
  getMyProfile,
  updateMyProfile,
  updateBasicInfo,
  updateSports,
  updateSkill,
  updateLocation,
  updateBio,
} from "../controllers/profile.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

// Full profile — fetch and update
router.get("/me", requireAuth, getMyProfile);
router.put("/me", requireAuth, updateMyProfile);

// Onboarding step-by-step routes (still used by onboarding flow)
router.post("/basic", requireAuth, updateBasicInfo);
router.post("/sports", requireAuth, updateSports);
router.post("/skill", requireAuth, updateSkill);
router.post("/location", requireAuth, updateLocation);
router.post("/bio", requireAuth, updateBio);

export default router;

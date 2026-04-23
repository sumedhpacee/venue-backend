import express from "express";
import {
  updateBasicInfo,
  updateSports,
  updateSkill,
  updateLocation,
  updateBio,
} from "../controllers/profile.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

// All profile routes are protected with Firebase auth
router.post("/basic", requireAuth, updateBasicInfo);
router.post("/sports", requireAuth, updateSports);
router.post("/skill", requireAuth, updateSkill);
router.post("/location", requireAuth, updateLocation);
router.post("/bio", requireAuth, updateBio);

export default router;

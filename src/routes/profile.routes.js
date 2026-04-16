import express from "express";
import {
  updateBasicInfo,
  updateSports,
  updateSkill,
  updateLocation,
  updateBio,
} from "../controllers/profile.controller.js";

const router = express.Router();

router.post("/basic", updateBasicInfo);
router.post("/sports", updateSports);
router.post("/skill", updateSkill);
router.post("/location", updateLocation);
router.post("/bio", updateBio);

export default router;

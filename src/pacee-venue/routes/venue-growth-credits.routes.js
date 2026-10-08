import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-growth-credits.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("growth_credits.read"), c.getGrowthCredits);
router.post("/", requirePermission("growth_credits.post"), c.postGrowthCreditEntry);

export default router;

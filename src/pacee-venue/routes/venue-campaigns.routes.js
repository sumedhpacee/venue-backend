import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-campaigns.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("campaigns.read"), c.listCampaigns);
router.post("/", requirePermission("campaigns.manage"), c.createCampaign);
router.get("/:id", requirePermission("campaigns.read"), c.getCampaign);
router.patch("/:id", requirePermission("campaigns.manage"), c.updateCampaign);
router.post("/:id/archive", requirePermission("campaigns.manage"), c.archiveCampaign);

export default router;

import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-equipment.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.patch("/:id", requirePermission("equipment.manage"), c.updateEquipmentIssue);

export default router;

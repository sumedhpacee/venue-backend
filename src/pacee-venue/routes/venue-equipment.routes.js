import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-equipment.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("equipment.read"), c.listEquipment);
router.post("/", requirePermission("equipment.manage"), c.createEquipment);

router.get("/:id/issues", requirePermission("equipment.read"), c.listEquipmentIssues);
router.post("/:id/issues", requirePermission("equipment.manage"), c.createEquipmentIssue);

router.get("/:id", requirePermission("equipment.read"), c.getEquipment);
router.patch("/:id", requirePermission("equipment.manage"), c.updateEquipment);
router.post("/:id/archive", requirePermission("equipment.manage"), c.archiveEquipment);

export default router;

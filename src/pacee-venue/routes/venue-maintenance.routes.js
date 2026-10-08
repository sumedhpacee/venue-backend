import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-maintenance.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("maintenance.read"), c.listMaintenanceTasks);
router.post("/", requirePermission("maintenance.manage"), c.createMaintenanceTask);
router.get("/:id", requirePermission("maintenance.read"), c.getMaintenanceTask);
router.patch("/:id", requirePermission("maintenance.manage"), c.updateMaintenanceTask);
router.post("/:id/complete", requirePermission("maintenance.manage"), c.completeMaintenanceTask);

export default router;

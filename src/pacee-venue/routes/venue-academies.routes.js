import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-academies.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("academies.read"), c.listAcademies);
router.post("/", requirePermission("academies.manage"), c.createAcademy);

router.get("/:id/batches", requirePermission("academies.read"), c.listBatchesForAcademy);
router.post("/:id/batches", requirePermission("academies.manage"), c.createBatch);

router.get("/:id", requirePermission("academies.read"), c.getAcademy);
router.patch("/:id", requirePermission("academies.manage"), c.updateAcademy);
router.post("/:id/archive", requirePermission("academies.manage"), c.archiveAcademy);

export default router;

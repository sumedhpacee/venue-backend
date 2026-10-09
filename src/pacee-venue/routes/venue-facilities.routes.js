import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listFacilities,
  addFacility,
  editFacility,
  removeFacility,
  listAllocations,
  addAllocation,
  removeAllocation,
} from "../controllers/venue-facilities.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("facilities.read"), listFacilities);
router.post("/", requirePermission("facilities.manage"), addFacility);
router.put("/:id", requirePermission("facilities.manage"), editFacility);
router.delete("/:id", requirePermission("facilities.manage"), removeFacility);
router.get("/:id/allocations", requirePermission("facilities.read"), listAllocations);
router.post("/:id/allocations", requirePermission("allocations.manage"), addAllocation);
router.delete("/:id/allocations/:allocId", requirePermission("allocations.manage"), removeAllocation);

export default router;

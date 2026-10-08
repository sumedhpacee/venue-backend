import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listStaff,
  addStaff,
  editStaff,
  removeStaff,
} from "../controllers/venue-staff.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("staff.read"), listStaff);
router.post("/", requirePermission("staff.manage"), addStaff);
router.put("/:id", requirePermission("staff.manage"), editStaff);
router.delete("/:id", requirePermission("staff.manage"), removeStaff);

export default router;

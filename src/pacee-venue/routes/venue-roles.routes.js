import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getRoles,
  postRole,
  patchRole,
  getPermissionCatalog,
  getRoleRestorePreview,
  postRestoreRoleDefaults,
} from "../controllers/venue-roles.controller.js";
import { venuePermissionWriteLimiter } from "../../middleware/rateLimit.middleware.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/permissions", requirePermission("roles.manage", "staff.read"), getPermissionCatalog);
router.get("/", getRoles);
router.post("/", requirePermission("roles.manage"), venuePermissionWriteLimiter, postRole);
router.get("/:id/restore-preview", requirePermission("roles.manage"), getRoleRestorePreview);
router.post(
  "/:id/restore-defaults",
  requirePermission("roles.manage"),
  venuePermissionWriteLimiter,
  postRestoreRoleDefaults,
);
router.patch("/:id", requirePermission("roles.manage"), venuePermissionWriteLimiter, patchRole);

export default router;

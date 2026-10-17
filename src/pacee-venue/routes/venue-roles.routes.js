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

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/permissions", requirePermission("roles.manage", "staff.read"), getPermissionCatalog);
router.get("/", requirePermission("roles.manage", "staff.read"), getRoles);
router.post("/", requirePermission("roles.manage"), postRole);
router.get(
  "/:id/restore-preview",
  requirePermission("roles.manage"),
  getRoleRestorePreview,
);
router.post(
  "/:id/restore-defaults",
  requirePermission("roles.manage"),
  postRestoreRoleDefaults,
);
router.patch("/:id", requirePermission("roles.manage"), patchRole);

export default router;

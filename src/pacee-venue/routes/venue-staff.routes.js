import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  addStaff,
  editStaff,
  removeStaff,
  putStaffRole,
  patchStaffStatus,
} from "../controllers/venue-staff.controller.js";
import {
  getMe,
  postPasswordChanged,
  getRbacDirectory,
} from "../controllers/venue-invites.controller.js";
import {
  getStaffMemberPermissions,
  putStaffMemberPermissions,
  postResetStaffMemberPermissions,
} from "../controllers/venue-staff-permissions.controller.js";
import { venuePermissionWriteLimiter } from "../../middleware/rateLimit.middleware.js";

const router = express.Router();

// Self routes — no venue assignment required yet
router.get("/me", requireVenueAuth, getMe);
router.post("/me/password-changed", requireVenueAuth, postPasswordChanged);

router.use(requireVenueAuth, loadVenueAccess);

// RBAC directory is the authoritative staff list for access (not venue_staff)
router.get("/", requirePermission("staff.read", "staff.invite"), getRbacDirectory);

// Individual staff permission overrides (not role_permissions)
router.get(
  "/:staffAccountId/permissions",
  requirePermission("staff.read", "roles.manage", "staff.invite"),
  getStaffMemberPermissions,
);
router.put(
  "/:staffAccountId/permissions",
  requirePermission("roles.manage", "staff.invite"),
  venuePermissionWriteLimiter,
  putStaffMemberPermissions,
);
router.post(
  "/:staffAccountId/permissions/reset",
  requirePermission("roles.manage", "staff.invite"),
  venuePermissionWriteLimiter,
  postResetStaffMemberPermissions,
);

// Staff role & status updates (RBAC)
router.put(
  "/:id/role",
  requirePermission("roles.manage", "staff.manage"),
  venuePermissionWriteLimiter,
  putStaffRole,
);
router.patch(
  "/:id/status",
  requirePermission("roles.manage", "staff.manage", "staff.invite"),
  venuePermissionWriteLimiter,
  patchStaffStatus,
);

// Legacy venue_staff display CRUD — does NOT grant VenueOS access
router.post("/", requirePermission("staff.manage"), addStaff);
router.put("/:id", requirePermission("staff.manage"), editStaff);
router.delete(
  "/:id",
  requirePermission("staff.manage", "staff.invite", "roles.manage"),
  venuePermissionWriteLimiter,
  removeStaff,
);

export default router;

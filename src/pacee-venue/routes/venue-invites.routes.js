import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import { enforceMustChangePassword } from "../middleware/venue-must-change-password.middleware.js";
import {
  venueInviteAcceptLimiter,
  venueInviteWriteLimiter,
} from "../../middleware/rateLimit.middleware.js";
import {
  getInvites,
  postInvite,
  postRevokeInvite,
  postAcceptInvite,
  postResendInvite,
} from "../controllers/venue-invites.controller.js";

const router = express.Router();

// Accept before loadVenueAccess — invitee may have no venue yet
router.post("/accept", requireVenueAuth, venueInviteAcceptLimiter, postAcceptInvite);

router.use(requireVenueAuth, loadVenueAccess, enforceMustChangePassword);
router.get("/", requirePermission("staff.invite", "staff.read"), getInvites);
router.post("/", requirePermission("staff.invite"), venueInviteWriteLimiter, postInvite);
router.post(
  "/:id/revoke",
  requirePermission("staff.invite"),
  venueInviteWriteLimiter,
  postRevokeInvite,
);
router.post(
  "/:id/resend",
  requirePermission("staff.invite"),
  venueInviteWriteLimiter,
  postResendInvite,
);

export default router;

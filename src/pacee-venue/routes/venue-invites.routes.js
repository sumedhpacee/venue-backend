import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import { enforceMustChangePassword } from "../middleware/venue-must-change-password.middleware.js";
import {
  getInvites,
  postInvite,
  postRevokeInvite,
  postAcceptInvite,
  postResendInvite,
} from "../controllers/venue-invites.controller.js";

const router = express.Router();

// Accept before loadVenueAccess — invitee may have no venue yet
router.post("/accept", requireVenueAuth, postAcceptInvite);

router.use(requireVenueAuth, loadVenueAccess, enforceMustChangePassword);
router.get("/", requirePermission("staff.invite", "staff.read"), getInvites);
router.post("/", requirePermission("staff.invite"), postInvite);
router.post("/:id/revoke", requirePermission("staff.invite"), postRevokeInvite);
router.post("/:id/resend", requirePermission("staff.invite"), postResendInvite);

export default router;

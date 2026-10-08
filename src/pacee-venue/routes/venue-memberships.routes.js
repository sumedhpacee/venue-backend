import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-memberships.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/plans", requirePermission("memberships.read"), c.listPlans);
router.post("/plans", requirePermission("memberships.manage"), c.createPlan);
router.patch("/plans/:id", requirePermission("memberships.manage"), c.updatePlan);
router.post("/plans/:id/archive", requirePermission("memberships.manage"), c.archivePlan);

router.get("/", requirePermission("memberships.read"), c.listMemberships);
router.post("/", requirePermission("memberships.manage"), c.assignMembership);
router.get("/:id", requirePermission("memberships.read"), c.getMembership);
router.patch("/:id", requirePermission("memberships.manage"), c.updateMembership);
router.post("/:id/cancel", requirePermission("memberships.manage"), c.cancelMembership);
router.post("/:id/renew", requirePermission("memberships.manage"), c.renewMembership);

export default router;

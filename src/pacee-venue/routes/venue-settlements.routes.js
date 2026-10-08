import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getSettlements,
  getSingleSettlement,
  createSettlement,
  patchSettlement,
  postMarkSettlementPaid,
} from "../controllers/venue-settlements.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("settlements.read"), getSettlements);
router.post("/", requirePermission("settlements.manage"), createSettlement);
router.post("/:id/mark-paid", requirePermission("settlements.manage"), postMarkSettlementPaid);
router.patch("/:id", requirePermission("settlements.manage"), patchSettlement);
router.get("/:id", requirePermission("settlements.read"), getSingleSettlement);

export default router;

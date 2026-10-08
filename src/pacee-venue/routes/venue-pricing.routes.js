import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listRules,
  addRule,
  editRule,
  removeRule,
  listPricing,
  addPricingSlot,
  editPricingSlot,
  removePricingSlot,
} from "../controllers/venue-pricing.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/rules", requirePermission("pricing.manage", "venue.read"), listRules);
router.post("/rules", requirePermission("pricing.manage"), addRule);
router.put("/rules/:id", requirePermission("pricing.manage"), editRule);
router.delete("/rules/:id", requirePermission("pricing.manage"), removeRule);

router.get("/", requirePermission("pricing.manage", "venue.read"), listPricing);
router.post("/", requirePermission("pricing.manage"), addPricingSlot);
router.put("/:id", requirePermission("pricing.manage"), editPricingSlot);
router.delete("/:id", requirePermission("pricing.manage"), removePricingSlot);

export default router;

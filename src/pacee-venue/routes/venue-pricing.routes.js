/**
 * ============================================================
 * PACEE-Venue — Pricing Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/pricing
 *
 * Endpoints:
 *   GET    /       → List all pricing slots
 *   POST   /       → Create a new pricing slot
 *   PUT    /:id    → Update a pricing slot
 *   DELETE /:id    → Delete a pricing slot
 * ============================================================
 */

import express          from "express";
import { requireAuth }  from "../../middleware/auth.middleware.js";
import {
  listPricing,
  addPricingSlot,
  editPricingSlot,
  removePricingSlot,
}                       from "../controllers/venue-pricing.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/",       listPricing);
router.post("/",      addPricingSlot);
router.put("/:id",    editPricingSlot);
router.delete("/:id", removePricingSlot);

export default router;

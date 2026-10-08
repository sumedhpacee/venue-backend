import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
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
router.use(requireVenueAuth);

// Pricing rules (draft/active lifecycle — Rule 8/9)
router.get("/rules",       listRules);
router.post("/rules",      addRule);
router.put("/rules/:id",   editRule);
router.delete("/rules/:id", removeRule);

// Direct venue_pricing slots (PACEE-facing)
router.get("/",       listPricing);
router.post("/",      addPricingSlot);
router.put("/:id",    editPricingSlot);
router.delete("/:id", removePricingSlot);

export default router;

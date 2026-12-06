/**
 * VenueOS — Pricing Controller (updated)
 * Routes: /api/v1/venue-dashboard/pricing
 *
 * Pricing Rules (VenueOS — draft/active lifecycle):
 *   GET    /rules           → list all pricing rules
 *   POST   /rules           → create a pricing rule (default draft)
 *   PUT    /rules/:id       → update/activate a rule (syncs to venue_pricing if active)
 *   DELETE /rules/:id       → deactivate rule (sets to draft, NOT hard delete)
 *
 * Direct venue_pricing slots (PACEE-facing):
 *   GET    /                → list direct venue_pricing rows
 *   POST   /                → create direct slot
 *   PUT    /:id             → update direct slot
 *   DELETE /:id             → delete direct slot
 */

import {
  getPricingRules,
  getVenuePricing,
  createPricingRule,
  updatePricingRule,
  deactivatePricingRule,
  createPricingSlot,
  updatePricingSlot,
  deletePricingSlot,
} from "../services/venue-pricing.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

const timeRe = /^\d{2}:\d{2}$/;

// ── Pricing Rules ─────────────────────────────────────────────

export const listRules = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const rules = await getPricingRules(access.venueId);
    return res.json({ rules });
  } catch (err) { 
    import("fs").then(fs => fs.appendFileSync("pricing_error.log", err.stack + "\n"));
    return res.status(err.status || 500).json({ error: err.message }); 
  }
};

export const addRule = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { startTime, endTime, price, status, name, facilityId } = req.body;
    if (!startTime || !endTime || price == null)
      return res.status(400).json({ error: "startTime, endTime, and price are required" });
    // facilityId optional: null/omitted = venue-wide covering window (syncs to venue_pricing for setup readiness)
    if (facilityId != null && facilityId !== "" && typeof facilityId !== "string" && typeof facilityId !== "number")
      return res.status(400).json({ error: "facilityId must be a string id when provided" });
    if (!timeRe.test(startTime) || !timeRe.test(endTime))
      return res.status(400).json({ error: "startTime and endTime must be HH:MM" });
    if (startTime >= endTime)
      return res.status(400).json({ error: "endTime must be after startTime" });
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0)
      return res.status(400).json({ error: "price must be a non-negative number" });
    const rule = await createPricingRule(access.venueId, access, {
      startTime,
      endTime,
      price: parsedPrice,
      status,
      name,
      facilityId: facilityId != null && facilityId !== "" ? facilityId : null,
    });
    return res.status(201).json({ rule });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

export const editRule = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { startTime, endTime, price, status, name, facilityId } = req.body;
    const rule = await updatePricingRule(req.params.id, access.venueId, access, {
      startTime,
      endTime,
      price,
      status,
      name,
      facilityId,
    });
    if (!rule) return res.status(404).json({ error: "Pricing rule not found" });
    return res.json({ rule });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

export const removeRule = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const deactivated = await deactivatePricingRule(req.params.id, access.venueId, access);
    if (!deactivated) return res.status(404).json({ error: "Pricing rule not found" });
    return res.json({ message: "Pricing rule deactivated (moved to draft)" });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

// ── Direct venue_pricing slots ────────────────────────────────

export const listPricing = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const pricing = await getVenuePricing(access.venueId);
    return res.json({ pricing });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

export const addPricingSlot = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { startTime, endTime, price } = req.body;
    if (!startTime || !endTime || price == null)
      return res.status(400).json({ error: "startTime, endTime, and price are required" });
    if (!timeRe.test(startTime) || !timeRe.test(endTime))
      return res.status(400).json({ error: "startTime and endTime must be HH:MM" });
    if (startTime >= endTime)
      return res.status(400).json({ error: "endTime must be after startTime" });
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0)
      return res.status(400).json({ error: "price must be a non-negative number" });
    const slot = await createPricingSlot(access.venueId, { startTime, endTime, price: parsedPrice });
    return res.status(201).json({ slot });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

export const editPricingSlot = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const slotId = parseInt(req.params.id, 10);
    if (!Number.isFinite(slotId)) return res.status(400).json({ error: "Invalid slot ID" });
    const { startTime, endTime, price } = req.body;
    const slot = await updatePricingSlot(slotId, access.venueId, { startTime, endTime, price });
    if (!slot) return res.status(404).json({ error: "Pricing slot not found" });
    return res.json({ slot });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

export const removePricingSlot = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const slotId = parseInt(req.params.id, 10);
    if (!Number.isFinite(slotId)) return res.status(400).json({ error: "Invalid slot ID" });
    const deleted = await deletePricingSlot(slotId, access.venueId);
    if (!deleted) return res.status(404).json({ error: "Pricing slot not found" });
    return res.json({ message: "Pricing slot deleted successfully" });
  } catch (err) { return res.status(err.status || 500).json({ error: err.message }); }
};

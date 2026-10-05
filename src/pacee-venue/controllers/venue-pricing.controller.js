/**
 * ============================================================
 * PACEE-Venue — Pricing Controller
 * ============================================================
 *
 * Handles HTTP requests for venue pricing slot management.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/pricing):
 *   GET    /        → listPricing      (all pricing slots)
 *   POST   /        → addPricingSlot   (create a new slot)
 *   PUT    /:id     → editPricingSlot  (update a slot)
 *   DELETE /:id     → removePricingSlot(delete a slot)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getVenuePricing,
  createPricingSlot,
  updatePricingSlot,
  deletePricingSlot,
}                          from "../services/venue-pricing.service.js";

// ─────────────────────────────────────────────────────────────
// Helper: resolveVenueId
// ─────────────────────────────────────────────────────────────
const resolveVenueId = async (userId) => {
  const rows = await venueDb`
    SELECT id FROM venues WHERE owner_id = ${userId} AND deleted_at IS NULL LIMIT 1;
  `;
  return rows[0]?.id ?? null;
};

// ─────────────────────────────────────────────────────────────
// GET /pricing
// ─────────────────────────────────────────────────────────────
/**
 * Returns all pricing slots for the authenticated owner's venue.
 * Response: { pricing: [{ id, startTime, endTime, price }, ...] }
 */
export const listPricing = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const pricing = await getVenuePricing(venueId);
    return res.json({ pricing });
  } catch (err) {
    console.error("List pricing error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch pricing" });
  }
};

// ─────────────────────────────────────────────────────────────
// POST /pricing
// ─────────────────────────────────────────────────────────────
/**
 * Creates a new pricing slot.
 *
 * Body: { startTime: "HH:MM", endTime: "HH:MM", price: number }
 * Response: { slot: { id, startTime, endTime, price } }
 */
export const addPricingSlot = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const { startTime, endTime, price } = req.body;

    // --- Validation ---
    if (!startTime || !endTime || price == null) {
      return res.status(400).json({ error: "startTime, endTime, and price are required" });
    }
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      return res.status(400).json({ error: "startTime and endTime must be HH:MM" });
    }
    if (startTime >= endTime) {
      return res.status(400).json({ error: "endTime must be after startTime" });
    }
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ error: "price must be a non-negative number" });
    }

    const slot = await createPricingSlot(venueId, { startTime, endTime, price: parsedPrice });
    return res.status(201).json({ slot });
  } catch (err) {
    console.error("Add pricing slot error:", err);
    return res.status(500).json({ error: err.message || "Failed to create pricing slot" });
  }
};

// ─────────────────────────────────────────────────────────────
// PUT /pricing/:id
// ─────────────────────────────────────────────────────────────
/**
 * Updates an existing pricing slot (partial update).
 *
 * Body: { startTime?, endTime?, price? }
 * Response: { slot: { id, startTime, endTime, price } }
 */
export const editPricingSlot = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const slotId = parseInt(req.params.id, 10);
    if (!Number.isFinite(slotId) || slotId < 1) {
      return res.status(400).json({ error: "Invalid slot ID" });
    }

    const { startTime, endTime, price } = req.body;

    const slot = await updatePricingSlot(slotId, venueId, { startTime, endTime, price });
    if (!slot) return res.status(404).json({ error: "Pricing slot not found" });

    return res.json({ slot });
  } catch (err) {
    console.error("Edit pricing slot error:", err);
    return res.status(500).json({ error: err.message || "Failed to update pricing slot" });
  }
};

// ─────────────────────────────────────────────────────────────
// DELETE /pricing/:id
// ─────────────────────────────────────────────────────────────
/**
 * Deletes a pricing slot.
 * Response: { message: "Pricing slot deleted" }
 */
export const removePricingSlot = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const slotId = parseInt(req.params.id, 10);
    if (!Number.isFinite(slotId) || slotId < 1) {
      return res.status(400).json({ error: "Invalid slot ID" });
    }

    const deleted = await deletePricingSlot(slotId, venueId);
    if (!deleted) return res.status(404).json({ error: "Pricing slot not found" });

    return res.json({ message: "Pricing slot deleted successfully" });
  } catch (err) {
    console.error("Remove pricing slot error:", err);
    return res.status(500).json({ error: err.message || "Failed to delete pricing slot" });
  }
};

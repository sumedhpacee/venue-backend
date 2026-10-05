/**
 * ============================================================
 * PACEE-Venue — Customers Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue owner's customer view.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/customers):
 *   GET  /            → listCustomers       (paginated customer list)
 *   GET  /:id/history → getCustomerHistory  (bookings at this venue)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getVenueCustomers,
  getCustomerBookingHistory,
}                          from "../services/venue-customers.service.js";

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
// GET /customers
// ─────────────────────────────────────────────────────────────
/**
 * Returns a paginated list of customers who have booked the venue.
 *
 * Query params:
 *   limit  - default 50
 *   offset - default 0
 *
 * Response: { customers: [...], total: number }
 */
export const listCustomers = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);

    const result = await getVenueCustomers(venueId, { limit, offset });
    return res.json(result);
  } catch (err) {
    console.error("List customers error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch customers" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /customers/:id/history
// ─────────────────────────────────────────────────────────────
/**
 * Returns the booking history for a specific customer at this venue.
 *
 * Response: { history: [{ id, bookingDate, startTime, ... }] }
 */
export const getCustomerHistory = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const customerId = req.params.id; // UUID — no parseInt
    if (!customerId) {
      return res.status(400).json({ error: "Customer ID is required" });
    }

    const history = await getCustomerBookingHistory(customerId, venueId);
    return res.json({ history });
  } catch (err) {
    console.error("Get customer history error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch customer history" });
  }
};

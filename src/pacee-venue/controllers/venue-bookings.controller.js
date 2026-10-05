/**
 * ============================================================
 * PACEE-Venue — Bookings Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue owner's booking management.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/bookings):
 *   GET    /            → listBookings   (paginated + filtered)
 *   GET    /:id         → getBooking     (single booking detail)
 *   DELETE /:id         → cancelBooking  (venue-initiated cancellation)
 *
 * All routes require the user to be authenticated AND the owner
 * of the venue being queried.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getVenueBookings,
  getBookingById,
  cancelVenueBooking,
}                          from "../services/venue-bookings.service.js";

// ─────────────────────────────────────────────────────────────
// Helper: resolveVenueId
// ─────────────────────────────────────────────────────────────
/**
 * Returns the venue ID owned by the current user, or null.
 * @param {string} userId
 * @returns {Promise<number|null>}
 */
const resolveVenueId = async (userId) => {
  const rows = await venueDb`
    SELECT id FROM venues
    WHERE  owner_id  = ${userId}
      AND  deleted_at IS NULL
    LIMIT  1;
  `;
  return rows[0]?.id ?? null;
};

// ─────────────────────────────────────────────────────────────
// GET /bookings
// ─────────────────────────────────────────────────────────────
/**
 * Returns a paginated, filterable list of bookings for the venue.
 *
 * Query params (all optional):
 *   status  - 'confirmed' | 'cancelled' | 'completed'
 *   date    - YYYY-MM-DD
 *   sport   - sport name (partial match)
 *   limit   - default 50
 *   offset  - default 0
 *
 * Response: { bookings: [...], total: number }
 */
export const listBookings = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const { status, date, sport } = req.query;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200); // cap at 200
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);

    const result = await getVenueBookings(venueId, { status, date, sport, limit, offset });
    return res.json(result);
  } catch (err) {
    console.error("List bookings error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch bookings" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /bookings/:id
// ─────────────────────────────────────────────────────────────
/**
 * Returns a single booking (must belong to the owner's venue).
 * Response: { booking: { ... } }
 */
export const getBooking = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const bookingId = parseInt(req.params.id, 10);
    if (!Number.isFinite(bookingId) || bookingId < 1) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const booking = await getBookingById(bookingId, venueId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    return res.json({ booking });
  } catch (err) {
    console.error("Get booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch booking" });
  }
};

// ─────────────────────────────────────────────────────────────
// DELETE /bookings/:id
// ─────────────────────────────────────────────────────────────
/**
 * Cancels a booking on behalf of the venue owner.
 * Response: { message: "Booking cancelled" }
 */
export const cancelBooking = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const bookingId = parseInt(req.params.id, 10);
    if (!Number.isFinite(bookingId) || bookingId < 1) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const cancelled = await cancelVenueBooking(bookingId, venueId);
    if (!cancelled) {
      return res.status(404).json({ error: "Booking not found or already cancelled" });
    }
    return res.json({ message: "Booking cancelled successfully" });
  } catch (err) {
    console.error("Cancel booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to cancel booking" });
  }
};

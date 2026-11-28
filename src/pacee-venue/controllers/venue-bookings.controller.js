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

import {
  getVenueBookings,
  getBookingById,
  cancelVenueBooking,
  createDeskBooking,
}                          from "../services/venue-bookings.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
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
    const access = await resolve(req, res); if (!access) return;
    const { status, date, sport } = req.query;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);
    const result = await getVenueBookings(access.venueId, { status, date, sport, limit, offset });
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
    const access = await resolve(req, res); if (!access) return;
    const bookingId = req.params.id;
    const booking = await getBookingById(bookingId, access.venueId);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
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
    const access = await resolve(req, res); if (!access) return;
    const bookingId = req.params.id;
    const cancelled = await cancelVenueBooking(bookingId, access.venueId, {
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
    });
    if (!cancelled) return res.status(404).json({ error: "Booking not found or already cancelled" });
    return res.json({ message: "Booking cancelled successfully" });
  } catch (err) {
    console.error("Cancel booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to cancel booking" });
  }
};

export const createBooking = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const {
      userId, guestCustomerId, sportId, bookingDate, startTime, endTime,
      facilityId, pricingRuleId, internalNotes, playerCount,
    } = req.body || {};

    if ((!userId && !guestCustomerId) || (userId && guestCustomerId)) {
      console.warn("Create booking rejected: missing XOR customer", {
        hasUserId: Boolean(userId),
        hasGuestCustomerId: Boolean(guestCustomerId),
        keys: Object.keys(req.body || {}),
      });
      return res.status(400).json({
        error: "Exactly one of userId or guestCustomerId is required",
        code: "CUSTOMER_REQUIRED",
      });
    }

    const booking = await createDeskBooking(access.venueId, access.staffAccountId, {
      userId: userId || null,
      guestCustomerId: guestCustomerId || null,
      sportId: sportId != null ? Number(sportId) : null,
      bookingDate,
      startTime,
      endTime,
      facilityId: facilityId || null,
      pricingRuleId: pricingRuleId || null,
      internalNotes: internalNotes || null,
      playerCount: playerCount != null ? Number(playerCount) : null,
      organisationId: access.organisationId,
    });
    return res.status(201).json({ booking });
  } catch (err) {
    console.error("Create booking error:", err);
    const detail =
      (err.cause && typeof err.cause.message === "string" && err.cause.message) ||
      err.message ||
      "Failed to create booking";
    return res.status(err.status || 500).json({ error: detail });
  }
};

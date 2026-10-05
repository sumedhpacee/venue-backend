/**
 * ============================================================
 * PACEE-Venue — Calendar Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue owner's calendar view.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/calendar):
 *   GET /slots?date=YYYY-MM-DD         → getDaySlots
 *   GET /month?year=YYYY&month=M       → getMonthView
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getCalendarSlots,
  getMonthOccupancy,
}                           from "../services/venue-calendar.service.js";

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
// GET /calendar/slots?date=YYYY-MM-DD
// ─────────────────────────────────────────────────────────────
/**
 * Returns the hourly slot schedule for a specific date.
 * Each slot shows whether it's booked, the price, and customer info.
 *
 * Response: { slots: [{ startTime, endTime, isBooked, price, booking }] }
 */
export const getDaySlots = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const { date } = req.query;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: "date query param is required (YYYY-MM-DD)" });
    }

    const slots = await getCalendarSlots(venueId, date);
    return res.json({ slots });
  } catch (err) {
    console.error("Get calendar slots error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch calendar slots" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /calendar/month?year=YYYY&month=M
// ─────────────────────────────────────────────────────────────
/**
 * Returns a daily occupancy count for every day in the given month.
 * Used to render the calendar heat-map / dot indicators.
 *
 * Response: { occupancy: [{ date: "YYYY-MM-DD", count: number }] }
 */
export const getMonthView = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const year  = parseInt(req.query.year,  10);
    const month = parseInt(req.query.month, 10);

    if (!Number.isFinite(year)  || year  < 2020 || year  > 2100 ||
        !Number.isFinite(month) || month < 1    || month > 12) {
      return res.status(400).json({ error: "Valid year and month (1–12) are required" });
    }

    const occupancy = await getMonthOccupancy(venueId, year, month);
    return res.json({ occupancy });
  } catch (err) {
    console.error("Get month view error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch month occupancy" });
  }
};

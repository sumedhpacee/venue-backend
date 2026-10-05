/**
 * ============================================================
 * PACEE-Venue — Calendar Service
 * ============================================================
 *
 * DB queries for the venue owner's calendar / availability view.
 *
 * Responsibilities:
 *  - Return hourly slot occupancy for a given date range
 *  - Return a compact "busy days" list for a month view
 *
 * This service reads bookings data; it does NOT create or
 * modify bookings (that lives in venue-bookings.service.js).
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getCalendarSlots
// ─────────────────────────────────────────────────────────────
/**
 * Returns hourly slot availability for a specific date at a venue.
 *
 * Each slot object contains:
 *  - startTime   : "HH:MM"
 *  - endTime     : "HH:MM"
 *  - isBooked    : boolean
 *  - price       : number | null (from venue_pricing)
 *  - booking     : { id, customerName, sportName } | null
 *
 * @param {number} venueId
 * @param {string} date - YYYY-MM-DD
 * @returns {Promise<object[]>}
 */
export const getCalendarSlots = async (venueId, date) => {
  // Fetch venue open/close times
  const venueRows = await venueDb`
    SELECT open_time, close_time
    FROM   venues
    WHERE  id = ${venueId}
      AND  deleted_at IS NULL
    LIMIT 1;
  `;

  if (!venueRows[0]) return [];

  const { open_time, close_time } = venueRows[0];

  // Fetch all bookings for this date (not cancelled)
  const bookingRows = await venueDb`
    SELECT
      b.id,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      u.display_name AS customer_name,
      s.name         AS sport_name
    FROM  bookings b
    JOIN  users  u ON u.id = b.user_id
    JOIN  sports s ON s.id = b.sport_id
    WHERE b.venue_id    = ${venueId}
      AND b.booking_date = ${date}::date
      AND b.status      != 'cancelled'
    ORDER BY b.start_time ASC;
  `;

  // Fetch pricing rows for slot cost lookup
  const pricingRows = await venueDb`
    SELECT start_time, end_time, price
    FROM   venue_pricing
    WHERE  venue_id = ${venueId}
    ORDER  BY start_time ASC;
  `;

  // Build a map: startTime (HH:MM) → booking info
  const bookedMap = {};
  for (const b of bookingRows) {
    const key = String(b.start_time).substring(0, 5);
    bookedMap[key] = {
      id:           b.id,
      customerName: b.customer_name,
      sportName:    b.sport_name,
      status:       b.status,
    };
  }

  // Parse open/close hours
  const [openH, openM] = String(open_time).substring(0, 5).split(":").map(Number);
  const [closeH]       = String(close_time).substring(0, 5).split(":").map(Number);

  const firstSlotH = openM > 0 ? openH + 1 : openH;
  const lastSlotH  = closeH - 1;

  // Build slot list
  const slots = [];
  for (let h = firstSlotH; h <= lastSlotH; h++) {
    const start = `${String(h).padStart(2, "0")}:00`;
    const end   = `${String(h + 1).padStart(2, "0")}:00`;

    const pricing = pricingRows.find(
      (p) =>
        start >= String(p.start_time).substring(0, 5) &&
        start <  String(p.end_time).substring(0, 5),
    );

    const booking = bookedMap[start] ?? null;

    slots.push({
      startTime: start,
      endTime:   end,
      isBooked:  Boolean(booking),
      price:     pricing ? Number(pricing.price) : null,
      booking,
    });
  }

  return slots;
};

// ─────────────────────────────────────────────────────────────
// getMonthOccupancy
// ─────────────────────────────────────────────────────────────
/**
 * Returns a daily booking count for every day of the given month.
 * Useful for rendering a heat-map on the calendar month view.
 *
 * @param {number} venueId
 * @param {number} year  - e.g. 2025
 * @param {number} month - 1-12
 * @returns {Promise<Array<{ date: string, count: number }>>}
 */
export const getMonthOccupancy = async (venueId, year, month) => {
  // Build YYYY-MM-01 and last day of month boundaries
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const to   = new Date(year, month, 0).toISOString().substring(0, 10); // last day

  const rows = await venueDb`
    SELECT
      booking_date::text AS date,
      COUNT(*)::int      AS count
    FROM  bookings
    WHERE venue_id    = ${venueId}
      AND booking_date >= ${from}::date
      AND booking_date <= ${to}::date
      AND status       != 'cancelled'
    GROUP BY booking_date
    ORDER BY booking_date ASC;
  `;

  return rows.map((r) => ({ date: r.date, count: r.count }));
};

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
import { resolveBookingPrice } from "./venue-booking-price.js";

// ─────────────────────────────────────────────────────────────
// buildCalendarSlotGrid (Pure helper for slot computation)
// ─────────────────────────────────────────────────────────────
export const buildCalendarSlotGrid = ({
  openTime,
  closeTime,
  bookings = [],
  pricingRows = [],
  allocations = [],
  date,
}) => {
  if (!openTime || !closeTime) return [];

  const bookedMap = {};
  for (const b of bookings) {
    const key = String(b.start_time).substring(0, 5);
    bookedMap[key] = {
      id:           b.id,
      customerName: b.customer_name,
      sportName:    b.sport_name,
      status:       b.status,
    };
  }

  const [openH, openM] = String(openTime).substring(0, 5).split(":").map(Number);
  const [closeH]       = String(closeTime).substring(0, 5).split(":").map(Number);

  const firstSlotH = openM > 0 ? openH + 1 : openH;
  const lastSlotH  = closeH - 1;

  const slots = [];
  for (let h = firstSlotH; h <= lastSlotH; h++) {
    const start = `${String(h).padStart(2, "0")}:00`;
    const end   = `${String(h + 1).padStart(2, "0")}:00`;

    const priced = resolveBookingPrice({
      startTime: start,
      endTime: end,
      pricingWindows: pricingRows,
      venueOpenTime: openTime,
      venueCloseTime: closeTime,
    });

    const booking = bookedMap[start] ?? null;

    let matchingAllocation = null;
    if (date && allocations.length > 0) {
      const slotStartIso = new Date(`${date}T${start}:00Z`).getTime();
      const slotEndIso = new Date(`${date}T${end}:00Z`).getTime();
      matchingAllocation = allocations.find((a) => {
        const aStart = new Date(a.starts_at).getTime();
        const aEnd = new Date(a.ends_at).getTime();
        return aStart < slotEndIso && aEnd > slotStartIso;
      }) ?? null;
    }

    const isBooked = Boolean(booking) || Boolean(matchingAllocation);

    slots.push({
      startTime: start,
      endTime:   end,
      isBooked,
      isBlocked: Boolean(matchingAllocation),
      price:     priced.ok ? priced.price : null,
      booking:   booking ?? (matchingAllocation ? {
        id:           matchingAllocation.id,
        customerName: `${String(matchingAllocation.kind).toUpperCase()} (${matchingAllocation.facility_name || "Facility"})`,
        sportName:    matchingAllocation.kind,
        status:       "blocked",
      } : null),
      allocation: matchingAllocation ? {
        id:           matchingAllocation.id,
        kind:         matchingAllocation.kind,
        facilityId:   matchingAllocation.facility_id,
        facilityName: matchingAllocation.facility_name,
      } : null,
    });
  }

  return slots;
};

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
 *  - isBlocked   : boolean (if occupied by maintenance, block, or closure)
 *  - price       : number | null (from venue_pricing)
 *  - booking     : { id, customerName, sportName } | null
 *  - allocation  : { id, kind, facilityId, facilityName } | null
 *
 * @param {number} venueId
 * @param {string} date - YYYY-MM-DD
 * @returns {Promise<object[]>}
 */
export const getCalendarSlots = async (venueId, date) => {
  if (!venueId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
    return [];
  }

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

  // Fetch active facility allocations (maintenance, block, holiday) for this date
  const allocationRows = await venueDb`
    SELECT
      fa.id,
      fa.facility_id,
      fa.kind,
      fa.starts_at,
      fa.ends_at,
      f.name AS facility_name
    FROM facility_allocations fa
    JOIN facilities f ON f.id = fa.facility_id
    WHERE f.venue_id = ${venueId}
      AND fa.status = 'active'
      AND fa.kind IN ('maintenance', 'block', 'holiday')
      AND fa.starts_at < (${date}::date + INTERVAL '1 day')
      AND fa.ends_at > ${date}::date
    ORDER BY fa.starts_at ASC;
  `;

  return buildCalendarSlotGrid({
    openTime: open_time,
    closeTime: close_time,
    bookings: bookingRows,
    pricingRows,
    allocations: allocationRows,
    date,
  });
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

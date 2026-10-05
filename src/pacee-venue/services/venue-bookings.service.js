/**
 * ============================================================
 * PACEE-Venue — Bookings Service
 * ============================================================
 *
 * DB queries for the venue owner's booking management view.
 *
 * Responsibilities:
 *  - List all bookings for a venue (with filters)
 *  - Approve / cancel a booking on behalf of the venue
 *  - Fetch a single booking detail
 *
 * Note: This is the VENUE-OWNER perspective.
 * The consumer-facing booking service lives at:
 *   src/services/bookings.service.js
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenueBookings
// ─────────────────────────────────────────────────────────────
/**
 * Returns a paginated list of bookings for a specific venue.
 *
 * Filters (all optional):
 *  @param {string|undefined} status       - 'confirmed' | 'cancelled' | 'completed'
 *  @param {string|undefined} date         - YYYY-MM-DD  (filter by booking_date)
 *  @param {string|undefined} sport        - sport name  (case-insensitive partial match)
 *  @param {number}           [limit=50]   - page size
 *  @param {number}           [offset=0]   - page offset
 *
 * @param {number} venueId
 * @param {object} filters
 * @returns {Promise<{ bookings: object[], total: number }>}
 */
export const getVenueBookings = async (venueId, filters = {}) => {
  const { status, date, sport, limit = 50, offset = 0 } = filters;

  const rows = await venueDb`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.created_at,
      s.name                AS sport_name,
      u.display_name        AS customer_name,
      u.phone               AS customer_phone,
      u.email               AS customer_email
    FROM bookings b
    JOIN sports   s ON s.id = b.sport_id
    JOIN users    u ON u.id = b.user_id
    WHERE b.venue_id = ${venueId}
      ${status ? venueDb`AND b.status = ${status}`          : venueDb``}
      ${date   ? venueDb`AND b.booking_date = ${date}::date` : venueDb``}
      ${sport  ? venueDb`AND LOWER(s.name) LIKE ${'%' + sport.toLowerCase() + '%'}` : venueDb``}
    ORDER BY b.booking_date DESC, b.start_time DESC
    LIMIT  ${limit}
    OFFSET ${offset};
  `;

  // Total count for pagination (same filters, no limit)
  const countRows = await venueDb`
    SELECT COUNT(*)::int AS total
    FROM bookings b
    JOIN sports   s ON s.id = b.sport_id
    WHERE b.venue_id = ${venueId}
      ${status ? venueDb`AND b.status = ${status}` : venueDb``}
      ${date   ? venueDb`AND b.booking_date = ${date}::date` : venueDb``}
      ${sport  ? venueDb`AND LOWER(s.name) LIKE ${'%' + sport.toLowerCase() + '%'}` : venueDb``};
  `;

  return {
    total: countRows[0]?.total ?? 0,
    bookings: rows.map((r) => ({
      id:            r.id,
      bookingDate:   r.booking_date,
      startTime:     r.start_time,
      endTime:       r.end_time,
      price:         Number(r.price),
      status:        r.status,
      createdAt:     r.created_at,
      sportName:     r.sport_name,
      customerName:  r.customer_name,
      customerPhone: r.customer_phone,
      customerEmail: r.customer_email,
    })),
  };
};

// ─────────────────────────────────────────────────────────────
// getBookingById
// ─────────────────────────────────────────────────────────────
/**
 * Fetch a single booking, scoped to a venue (ownership check).
 *
 * @param {number} bookingId
 * @param {number} venueId
 * @returns {Promise<object|null>}
 */
export const getBookingById = async (bookingId, venueId) => {
  const rows = await venueDb`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.created_at,
      s.name         AS sport_name,
      u.display_name AS customer_name,
      u.phone        AS customer_phone,
      u.email        AS customer_email
    FROM bookings b
    JOIN sports s ON s.id = b.sport_id
    JOIN users  u ON u.id = b.user_id
    WHERE b.id = ${bookingId}
      AND b.venue_id = ${venueId}
    LIMIT 1;
  `;

  if (!rows[0]) return null;

  const r = rows[0];
  return {
    id:            r.id,
    bookingDate:   r.booking_date,
    startTime:     r.start_time,
    endTime:       r.end_time,
    price:         Number(r.price),
    status:        r.status,
    createdAt:     r.created_at,
    sportName:     r.sport_name,
    customerName:  r.customer_name,
    customerPhone: r.customer_phone,
    customerEmail: r.customer_email,
  };
};

// ─────────────────────────────────────────────────────────────
// cancelVenueBooking
// ─────────────────────────────────────────────────────────────
/**
 * Cancels a booking on behalf of the venue owner.
 * Only cancels if the booking belongs to this venue and is not
 * already cancelled.
 *
 * @param {number} bookingId
 * @param {number} venueId
 * @returns {Promise<boolean>} true if cancelled, false if not found / already cancelled
 */
export const cancelVenueBooking = async (bookingId, venueId) => {
  const rows = await venueDb`
    UPDATE bookings
    SET    status     = 'cancelled',
           updated_at = NOW()
    WHERE  id       = ${bookingId}
      AND  venue_id = ${venueId}
      AND  status  != 'cancelled'
    RETURNING id;
  `;
  return rows.length > 0;
};

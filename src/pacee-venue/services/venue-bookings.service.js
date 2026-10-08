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
  if (rows.length === 0) return false;

  await venueDb`
    UPDATE facility_allocations
    SET    status = 'cancelled'
    WHERE  booking_id = ${bookingId}
      AND  status = 'active';
  `;
  return true;
};

/**
 * Desk booking create (VenueOS standalone).
 * Requires VenueOS users.id (not guest_customer_id on bookings).
 * Transaction: bookings + booking_details + optional facility_allocations.
 */
export const createDeskBooking = async (venueId, staffAccountId, {
  userId,
  sportId,
  bookingDate,
  startTime,
  endTime,
  facilityId = null,
  pricingRuleId = null,
  internalNotes = null,
  playerCount = null,
}) => {
  if (!userId || !sportId || !bookingDate || !startTime || !endTime) {
    throw Object.assign(
      new Error("userId, sportId, bookingDate, startTime, endTime are required"),
      { status: 400 }
    );
  }
  if (startTime >= endTime) {
    throw Object.assign(new Error("endTime must be after startTime"), { status: 400 });
  }

  const sportOk = await venueDb`
    SELECT 1 FROM venue_sports
    WHERE venue_id = ${venueId} AND sport_id = ${sportId}
    LIMIT 1;
  `;
  if (!sportOk[0]) {
    throw Object.assign(new Error("Sport is not available at this venue"), { status: 400 });
  }

  const customerOk = await venueDb`
    SELECT 1 FROM venue_customers
    WHERE venue_id = ${venueId} AND user_id = ${userId}
    LIMIT 1;
  `;
  const priorBooking = await venueDb`
    SELECT 1 FROM bookings
    WHERE venue_id = ${venueId} AND user_id = ${userId}
    LIMIT 1;
  `;
  if (!customerOk[0] && !priorBooking[0]) {
    throw Object.assign(
      new Error("Customer must be a venue customer (register walk-in with matching user phone first)"),
      { status: 400 }
    );
  }

  const priceRows = await venueDb`
    SELECT price FROM venue_pricing
    WHERE venue_id = ${venueId}
      AND ${startTime}::time >= start_time
      AND ${startTime}::time < end_time
    ORDER BY start_time ASC
    LIMIT 1;
  `;
  const price = priceRows[0]?.price;
  if (price == null) {
    throw Object.assign(new Error("No pricing available for this slot"), { status: 422 });
  }

  if (facilityId) {
    const fac = await venueDb`
      SELECT id, status, sport_id FROM facilities
      WHERE id = ${facilityId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (!fac[0]) {
      throw Object.assign(new Error("Facility not found"), { status: 404 });
    }
    if (fac[0].status !== "active") {
      throw Object.assign(new Error("Facility is not active"), { status: 409 });
    }
  }

  const startsAt = `${bookingDate}T${startTime.length === 5 ? startTime + ":00" : startTime}`;
  const endsAt = `${bookingDate}T${endTime.length === 5 ? endTime + ":00" : endTime}`;

  try {
    const results = await venueDb.transaction([
      venueDb`
        INSERT INTO bookings (
          user_id, venue_id, sport_id, booking_date, start_time, end_time, price, status, payment_status
        )
        VALUES (
          ${userId}, ${venueId}, ${sportId}, ${bookingDate}::date,
          ${startTime}::time, ${endTime}::time, ${price}, 'confirmed', 'pending'
        )
        RETURNING id, user_id, venue_id, sport_id, booking_date, start_time, end_time, price, status, payment_status, created_at;
      `,
    ]);

    const booking = results[0][0];

    await venueDb`
      INSERT INTO booking_details (
        booking_id, created_by_staff_id, pricing_rule_id,
        internal_notes, player_count, created_at, updated_at
      )
      VALUES (
        ${booking.id}, ${staffAccountId}, ${pricingRuleId},
        ${internalNotes}, ${playerCount}, NOW(), NOW()
      )
      ON CONFLICT (booking_id) DO UPDATE SET
        created_by_staff_id = EXCLUDED.created_by_staff_id,
        updated_at = NOW();
    `;

    if (facilityId) {
      try {
        await venueDb`
          INSERT INTO facility_allocations (
            facility_id, booking_id, kind, starts_at, ends_at, status, created_at
          )
          VALUES (
            ${facilityId}, ${booking.id}, 'booking',
            ${startsAt}::timestamptz, ${endsAt}::timestamptz,
            'active', NOW()
          );
        `;
      } catch (allocErr) {
        // Roll back booking if allocation fails
        await venueDb`DELETE FROM booking_details WHERE booking_id = ${booking.id}`;
        await venueDb`DELETE FROM bookings WHERE id = ${booking.id}`;
        if (allocErr.code === "23P01" || allocErr.message?.includes("exclusion")) {
          throw Object.assign(
            new Error("Facility is already allocated for the requested time range."),
            { status: 409 }
          );
        }
        throw allocErr;
      }
    }

    return getBookingById(booking.id, venueId);
  } catch (err) {
    if (err.status) throw err;
    // unique violation on booking slot
    if (err.code === "23505" || err.message?.includes("duplicate") || err.message?.includes("unique")) {
      throw Object.assign(new Error("This time slot is already booked"), { status: 409 });
    }
    throw err;
  }
};

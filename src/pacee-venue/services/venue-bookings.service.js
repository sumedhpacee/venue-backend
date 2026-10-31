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
import { writeAuditEvent } from "./venue-audit.service.js";

const toHm = (value) => {
  if (value == null) return "";
  const s = String(value);
  return s.length >= 5 ? s.slice(0, 5) : s;
};

/**
 * Desk booking amount: matching venue_pricing window, then facility base, then ₹500.
 * Prefer the latest-starting matching window so 18:00 hits an evening rule, not a
 * morning window that accidentally overlaps.
 */
export const resolveDeskBookingPrice = (startTime, windows = [], facilityBasePrice = null) => {
  const start = toHm(startTime);
  const matches = (windows || []).filter((window) => {
    const windowStart = toHm(window.startTime ?? window.start_time);
    const windowEnd = toHm(window.endTime ?? window.end_time);
    return Boolean(windowStart && windowEnd && start >= windowStart && start < windowEnd);
  });
  matches.sort((a, b) =>
    toHm(b.startTime ?? b.start_time).localeCompare(toHm(a.startTime ?? a.start_time)),
  );
  if (matches[0]?.price != null) return Number(matches[0].price);
  if (facilityBasePrice != null && facilityBasePrice !== "") return Number(facilityBasePrice);
  return 500;
};

export const formatVenueBookingRow = (r) => ({
  id: r.id,
  bookingDate: r.booking_date,
  startTime: r.start_time,
  endTime: r.end_time,
  price: Number(r.price),
  status: r.status,
  paymentStatus: r.payment_status,
  paidAmount: Number(r.paid_amount ?? 0),
  createdAt: r.created_at,
  sportName: r.sport_name,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  customerEmail: r.customer_email,
  facilityId: r.facility_id ?? null,
  facilityName: r.facility_name ?? null,
  playerCount: r.player_count ?? null,
  internalNotes: r.internal_notes ?? null,
  createdByStaffName: r.created_by_staff_name ?? null,
});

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

  // Execute data query and total count query in parallel
  const [rows, countRows] = await Promise.all([
    venueDb`
      SELECT
        b.id,
        b.booking_date,
        b.start_time,
        b.end_time,
        b.price,
        b.status,
        b.payment_status,
        b.created_at,
        s.name                AS sport_name,
        u.display_name        AS customer_name,
        u.phone               AS customer_phone,
        u.email               AS customer_email,
        bd.player_count,
        bd.internal_notes,
        creator.display_name  AS created_by_staff_name,
        (
          SELECT fa.facility_id
          FROM facility_allocations fa
          WHERE fa.booking_id = b.id AND fa.kind = 'booking'
          ORDER BY (fa.status = 'active') DESC, fa.created_at DESC NULLS LAST, fa.id DESC
          LIMIT 1
        ) AS facility_id,
        (
          SELECT f.name
          FROM facility_allocations fa
          JOIN facilities f ON f.id = fa.facility_id
          WHERE fa.booking_id = b.id AND fa.kind = 'booking'
          ORDER BY (fa.status = 'active') DESC, fa.created_at DESC NULLS LAST, fa.id DESC
          LIMIT 1
        ) AS facility_name,
        (
          SELECT COALESCE(SUM(pa.amount), 0)
          FROM payment_allocations pa
          JOIN payments p ON p.id = pa.payment_id
          WHERE pa.booking_id = b.id AND p.status = 'paid'
        ) AS paid_amount
      FROM bookings b
      JOIN sports   s ON s.id = b.sport_id
      JOIN users    u ON u.id = b.user_id
      LEFT JOIN booking_details bd ON bd.booking_id = b.id
      LEFT JOIN staff_accounts creator ON creator.id = bd.created_by_staff_id
      WHERE b.venue_id = ${venueId}
        ${status ? venueDb`AND b.status = ${status}`          : venueDb``}
        ${date   ? venueDb`AND b.booking_date = ${date}::date` : venueDb``}
        ${sport  ? venueDb`AND LOWER(s.name) LIKE ${'%' + sport.toLowerCase() + '%'}` : venueDb``}
      ORDER BY b.booking_date DESC, b.start_time DESC
      LIMIT  ${limit}
      OFFSET ${offset};
    `,
    venueDb`
      SELECT COUNT(*)::int AS total
      FROM bookings b
      JOIN sports   s ON s.id = b.sport_id
      WHERE b.venue_id = ${venueId}
        ${status ? venueDb`AND b.status = ${status}` : venueDb``}
        ${date   ? venueDb`AND b.booking_date = ${date}::date` : venueDb``}
        ${sport  ? venueDb`AND LOWER(s.name) LIKE ${'%' + sport.toLowerCase() + '%'}` : venueDb``};
    `,
  ]);

  return {
    total: countRows[0]?.total ?? 0,
    bookings: rows.map(formatVenueBookingRow),
  };
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─────────────────────────────────────────────────────────────
// getBookingById
// ─────────────────────────────────────────────────────────────
/**
 * Fetch a single booking, scoped to a venue (ownership check).
 *
 * @param {number|string} bookingId
 * @param {number} venueId
 * @returns {Promise<object|null>}
 */
export const getBookingById = async (bookingId, venueId) => {
  if (!bookingId || !UUID_REGEX.test(String(bookingId).trim())) {
    return null;
  }

  const rows = await venueDb`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.payment_status,
      b.created_at,
      s.name         AS sport_name,
      u.display_name AS customer_name,
      u.phone        AS customer_phone,
      u.email        AS customer_email,
      bd.player_count,
      bd.internal_notes,
      creator.display_name AS created_by_staff_name,
      (
        SELECT fa.facility_id
        FROM facility_allocations fa
        WHERE fa.booking_id = b.id AND fa.kind = 'booking'
        ORDER BY (fa.status = 'active') DESC, fa.created_at DESC NULLS LAST, fa.id DESC
        LIMIT 1
      ) AS facility_id,
      (
        SELECT f.name
        FROM facility_allocations fa
        JOIN facilities f ON f.id = fa.facility_id
        WHERE fa.booking_id = b.id AND fa.kind = 'booking'
        ORDER BY (fa.status = 'active') DESC, fa.created_at DESC NULLS LAST, fa.id DESC
        LIMIT 1
      ) AS facility_name,
      (
        SELECT COALESCE(SUM(pa.amount), 0)
        FROM payment_allocations pa
        JOIN payments p ON p.id = pa.payment_id
        WHERE pa.booking_id = b.id AND p.status = 'paid'
      ) AS paid_amount
    FROM bookings b
    JOIN sports s ON s.id = b.sport_id
    JOIN users  u ON u.id = b.user_id
    LEFT JOIN booking_details bd ON bd.booking_id = b.id
    LEFT JOIN staff_accounts creator ON creator.id = bd.created_by_staff_id
    WHERE b.id = ${bookingId}
      AND b.venue_id = ${venueId}
    LIMIT 1;
  `;

  if (!rows[0]) return null;

  return formatVenueBookingRow(rows[0]);
};

// ─────────────────────────────────────────────────────────────
// cancelVenueBooking
// ─────────────────────────────────────────────────────────────
/**
 * Cancels a booking on behalf of the venue owner.
 * Only cancels if the booking belongs to this venue and is not
 * already cancelled.
 *
 * @param {number|string} bookingId
 * @param {number} venueId
 * @param {object} [auditContext]
 * @returns {Promise<boolean>} true if cancelled, false if not found / already cancelled
 */
export const cancelVenueBooking = async (bookingId, venueId, auditContext = {}) => {
  if (!bookingId || !UUID_REGEX.test(String(bookingId).trim())) {
    return false;
  }

  const rows = await venueDb`
    UPDATE bookings
    SET    status     = 'cancelled',
           updated_at = NOW()
    WHERE  id       = ${bookingId}
      AND  venue_id = ${venueId}
      AND  status NOT IN ('cancelled', 'completed')
    RETURNING id;
  `;
  if (rows.length === 0) return false;

  await venueDb`
    UPDATE facility_allocations
    SET    status = 'cancelled'
    WHERE  booking_id = ${bookingId}
      AND  status = 'active';
  `;

  if (auditContext.staffAccountId && auditContext.organisationId) {
    await writeAuditEvent({
      staffAccountId: auditContext.staffAccountId,
      organisationId: auditContext.organisationId,
      venueId,
      action: "booking.cancelled",
      targetType: "booking",
      targetId: String(bookingId),
      metadata: { venueId },
    });
  }

  return true;
};

/**
 * Desk booking create (VenueOS standalone).
 * Auto-resolves userId, sportId, price if not explicitly provided.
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
  organisationId = null,
}) => {
  if (!bookingDate || !startTime || !endTime) {
    throw Object.assign(
      new Error("bookingDate, startTime, endTime are required"),
      { status: 400 }
    );
  }
  if (startTime >= endTime) {
    throw Object.assign(new Error("endTime must be after startTime"), { status: 400 });
  }

  // 1. Resolve effective facility if needed
  let effectiveSportId = sportId ? Number(sportId) : null;
  if (facilityId) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(facilityId).trim());
    if (!isUuid) {
      // Mock / placeholder ID from frontend (e.g. a45-f1) — treat as null facility
      facilityId = null;
    } else {
      const fac = await venueDb`
        SELECT id, status, sport_id, base_price, venue_id FROM facilities
        WHERE id = ${facilityId} AND venue_id = ${venueId}
        LIMIT 1;
      `;
      if (!fac[0]) {
        throw Object.assign(new Error("Facility not found for this venue"), { status: 404 });
      }
      if (fac[0].status === "inactive" || fac[0].status === "archived") {
        throw Object.assign(new Error("Facility is not active"), { status: 409 });
      }
      if (!effectiveSportId && fac[0].sport_id) {
        effectiveSportId = fac[0].sport_id;
      }
    }
  }

  // 2. Resolve sport if not provided
  if (!effectiveSportId) {
    const venueSportRow = await venueDb`
      SELECT sport_id FROM venue_sports
      WHERE venue_id = ${venueId}
      LIMIT 1;
    `;
    effectiveSportId = venueSportRow[0]?.sport_id || 1;
  }

  // Ensure sport is valid for venue
  const sportOk = await venueDb`
    SELECT 1 FROM venue_sports
    WHERE venue_id = ${venueId} AND sport_id = ${effectiveSportId}
    LIMIT 1;
  `;
  if (!sportOk[0]) {
    await venueDb`
      INSERT INTO venue_sports (venue_id, sport_id)
      VALUES (${venueId}, ${effectiveSportId})
      ON CONFLICT DO NOTHING;
    `;
  }

  // 3. Resolve user (if not provided, auto-link to existing customer or active user)
  let effectiveUserId = userId;
  if (!effectiveUserId) {
    const custRow = await venueDb`
      SELECT user_id FROM venue_customers
      WHERE venue_id = ${venueId}
      LIMIT 1;
    `;
    if (custRow[0]?.user_id) {
      effectiveUserId = custRow[0].user_id;
    } else {
      const anyUser = await venueDb`SELECT id FROM users LIMIT 1;`;
      effectiveUserId = anyUser[0]?.id;
    }
  }

  if (effectiveUserId) {
    await venueDb`
      INSERT INTO venue_customers (venue_id, user_id, created_at)
      VALUES (${venueId}, ${effectiveUserId}, NOW())
      ON CONFLICT (venue_id, user_id) DO NOTHING;
    `;
  }

  // 4. Resolve price (venue_pricing window containing start -> facility base_price -> 500)
  const priceRows = await venueDb`
    SELECT start_time, end_time, price FROM venue_pricing
    WHERE venue_id = ${venueId}
    ORDER BY start_time ASC;
  `;
  let facilityBasePrice = null;
  if (facilityId) {
    const facPrice = await venueDb`SELECT base_price FROM facilities WHERE id = ${facilityId} LIMIT 1;`;
    if (facPrice[0]?.base_price != null) facilityBasePrice = facPrice[0].base_price;
  }
  const price = resolveDeskBookingPrice(startTime, priceRows, facilityBasePrice);

  const startsAt = `${bookingDate}T${startTime.length === 5 ? startTime + ":00" : startTime}`;
  const endsAt = `${bookingDate}T${endTime.length === 5 ? endTime + ":00" : endTime}`;

  try {
    const results = await venueDb.transaction([
      venueDb`
        INSERT INTO bookings (
          user_id, venue_id, sport_id, booking_date, start_time, end_time, price, status, payment_status
        )
        VALUES (
          ${effectiveUserId}, ${venueId}, ${effectiveSportId}, ${bookingDate}::date,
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

    if (staffAccountId && organisationId) {
      await writeAuditEvent({
        staffAccountId,
        organisationId,
        venueId,
        action: "booking.created",
        targetType: "booking",
        targetId: booking.id,
        metadata: { bookingDate, startTime, endTime, price: Number(price), facilityId },
      });
    }

    return getBookingById(booking.id, venueId);
  } catch (err) {
    if (err.status) throw err;
    if (err.code === "23505" || err.message?.includes("duplicate") || err.message?.includes("unique")) {
      throw Object.assign(new Error("This time slot is already booked"), { status: 409 });
    }
    throw err;
  }
};


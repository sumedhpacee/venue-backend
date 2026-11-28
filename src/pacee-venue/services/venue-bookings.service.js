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
import { resolveBookingPrice, throwIfPriceRejected } from "./venue-booking-price.js";
import { assertExactlyOneCustomer } from "./venue-customer-scope.js";

const DESK_FIREBASE_PREFIX = "venueos-desk:";

async function ensureVenueCustomerLink(venueId, userId) {
  await venueDb`
    INSERT INTO venue_customers (venue_id, user_id, created_at)
    VALUES (${venueId}, ${userId}, NOW())
    ON CONFLICT (venue_id, user_id) DO NOTHING;
  `;
}

/**
 * Resolve bookings.user_id from explicit desk customer XOR.
 * Guests map to a VenueOS users row (Option A: firebase_uid = venueos-desk:{guestId}).
 * Never falls back to LIMIT 1.
 */
export const resolveDeskBookingUserId = async (venueId, { userId, guestCustomerId }) => {
  try {
    assertExactlyOneCustomer(userId, guestCustomerId);
  } catch (err) {
    throw Object.assign(new Error("CUSTOMER_REQUIRED"), { status: 400, cause: err });
  }

  if (userId) {
    // Desk customer search includes PACEE directory users who are not yet in
    // venue_customers. Accept a real users row and link on first booking —
    // do not require a prior venue_customers / bookings row.
    const userRows = await venueDb`
      SELECT id FROM users
      WHERE id = ${userId}
        AND deleted_at IS NULL
      LIMIT 1;
    `;
    if (!userRows[0]) {
      throw Object.assign(new Error("CUSTOMER_NOT_IN_VENUE"), { status: 404 });
    }
    await ensureVenueCustomerLink(venueId, userId);
    return userId;
  }

  const guestRows = await venueDb`
    SELECT id, venue_id, name, phone, converted_user_id
    FROM guest_customers
    WHERE id = ${guestCustomerId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!guestRows[0]) {
    throw Object.assign(new Error("CUSTOMER_NOT_IN_VENUE"), { status: 404 });
  }
  const guest = guestRows[0];

  if (guest.converted_user_id) {
    await ensureVenueCustomerLink(venueId, guest.converted_user_id);
    return guest.converted_user_id;
  }

  let matchedUserId = null;
  if (guest.phone) {
    const byPhone = await venueDb`
      SELECT id FROM users WHERE phone = ${guest.phone} LIMIT 1;
    `;
    if (byPhone[0]) matchedUserId = byPhone[0].id;
  }

  if (!matchedUserId) {
    const firebaseUid = `${DESK_FIREBASE_PREFIX}${guest.id}`;
    try {
      const inserted = await venueDb`
        INSERT INTO users (firebase_uid, display_name, phone, provider)
        VALUES (
          ${firebaseUid},
          ${guest.name || "Walk-in"},
          ${guest.phone || null},
          'venueos_desk'
        )
        RETURNING id;
      `;
      matchedUserId = inserted[0].id;
    } catch (err) {
      if (err.code === "23505") {
        const again = await venueDb`
          SELECT id FROM users
          WHERE firebase_uid = ${firebaseUid}
             OR (${guest.phone}::text IS NOT NULL AND phone = ${guest.phone})
          LIMIT 1;
        `;
        if (again[0]) matchedUserId = again[0].id;
        else throw err;
      } else {
        throw err;
      }
    }
  }

  await venueDb`
    UPDATE guest_customers
    SET converted_user_id = ${matchedUserId},
        converted_at = COALESCE(converted_at, NOW()),
        updated_at = NOW()
    WHERE id = ${guest.id}
      AND converted_user_id IS NULL;
  `;
  await ensureVenueCustomerLink(venueId, matchedUserId);
  return matchedUserId;
};

/** Normalize PG date/time drivers to stable VenueOS strings. */
const asDateKey = (value) => {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // node-pg maps DATE to a Date at local midnight. UTC getters shift the
    // calendar day behind for positive offsets (e.g. IST → previous day).
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const text = String(value).trim();
  const m = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : text.slice(0, 10);
};

const asTimeHm = (value) => {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const hh = String(value.getUTCHours()).padStart(2, "0");
    const mm = String(value.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }
  const text = String(value).trim();
  const m = text.match(/(\d{1,2}):(\d{2})/);
  if (!m) return text.slice(0, 5);
  return `${String(m[1]).padStart(2, "0")}:${m[2]}`;
};

export const formatVenueBookingRow = (r) => ({
  id: r.id,
  bookingDate: asDateKey(r.booking_date),
  startTime: asTimeHm(r.start_time),
  endTime: asTimeHm(r.end_time),
  price: Number(r.price),
  status: r.status,
  paymentStatus: r.payment_status,
  paidAmount: Number(r.paid_amount ?? 0),
  createdAt: r.created_at,
  sportName: r.sport_name,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  customerEmail: r.customer_email,
  facilityId: r.facility_id != null ? String(r.facility_id) : null,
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
        to_char(b.booking_date, 'YYYY-MM-DD') AS booking_date,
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
      to_char(b.booking_date, 'YYYY-MM-DD') AS booking_date,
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

  const existing = await venueDb`
    SELECT id, status FROM bookings
    WHERE id = ${bookingId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) return false;
  // Idempotent: already cancelled is success (avoids 404 on double-click / retry).
  if (existing[0].status === "cancelled") {
    await venueDb`
      UPDATE facility_allocations
      SET    status = 'cancelled'
      WHERE  booking_id = ${bookingId}
        AND  status = 'active';
    `;
    return true;
  }
  if (existing[0].status === "completed") return false;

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
 * Requires explicit userId XOR guestCustomerId. Price from resolveBookingPrice (B1).
 * Transaction: bookings + booking_details + optional facility_allocations.
 */
export const createDeskBooking = async (venueId, staffAccountId, {
  userId = null,
  guestCustomerId = null,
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

  // 3. Resolve user from explicit XOR customer — never LIMIT 1 fallback
  const effectiveUserId = await resolveDeskBookingUserId(venueId, {
    userId,
    guestCustomerId,
  });

  // 4. Resolve price: facility rules first, then venue-wide rules, then venue_pricing.
  // No ₹500 / base_price fallback.
  const venueHours = await venueDb`
    SELECT open_time, close_time FROM venues
    WHERE id = ${venueId}
      AND deleted_at IS NULL
    LIMIT 1;
  `;
  let priceRows = [];
  if (facilityId) {
    priceRows = await venueDb`
      SELECT start_time, end_time, price FROM pricing_rules
      WHERE venue_id = ${venueId}
        AND status = 'active'
        AND facility_id = ${facilityId}
      ORDER BY start_time ASC;
    `;
  }
  if (priceRows.length === 0) {
    priceRows = await venueDb`
      SELECT start_time, end_time, price FROM pricing_rules
      WHERE venue_id = ${venueId}
        AND status = 'active'
        AND facility_id IS NULL
      ORDER BY start_time ASC;
    `;
  }
  if (priceRows.length === 0) {
    priceRows = await venueDb`
      SELECT start_time, end_time, price FROM venue_pricing
      WHERE venue_id = ${venueId}
      ORDER BY start_time ASC;
    `;
  }
  const resolved = resolveBookingPrice({
    startTime,
    endTime,
    pricingWindows: priceRows,
    venueOpenTime: venueHours[0]?.open_time,
    venueCloseTime: venueHours[0]?.close_time,
  });
  const price = throwIfPriceRejected(resolved).price;

  // Persist wall-clock local slot times without shifting the calendar day.
  // (+05:30 matches VenueOS India ops; allocations are filtered by civil date.)
  const startHm = startTime.length === 5 ? `${startTime}:00` : startTime;
  const endHm = endTime.length === 5 ? `${endTime}:00` : endTime;
  const startsAt = `${bookingDate}T${startHm}+05:30`;
  const endsAt = `${bookingDate}T${endHm}+05:30`;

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


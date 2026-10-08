/**
 * ============================================================
 * VenueOS — Customers & Guest Customers Service
 * ============================================================
 *
 * Implements the walk-in / guest customer flow:
 *
 *   1. Staff enters name + phone.
 *   2. Check PACEE users for a matching phone.
 *      → If match: create/return venue_customers row linked to user.
 *      → If no match: create/return guest_customers row.
 *   3. Guest phone is unique per venue (not globally).
 *   4. PACEE booking customers are also surfaced here.
 *
 * Guest status: active | blocked | archived
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import { sql }     from "../../config/db.js";

// ─────────────────────────────────────────────────────────────
// listVenueCustomers
// ─────────────────────────────────────────────────────────────
/**
 * Returns all customers for a venue:
 *  - PACEE users who have made bookings at this venue
 *  - VenueOS guest customers registered at this venue
 */
export const listVenueCustomers = async (venueId, { limit = 50, offset = 0 } = {}) => {
  // PACEE booking customers
  const paceeRows = await venueDb`
    SELECT
      'pacee'           AS source,
      u.id::text        AS id,
      u.display_name    AS name,
      u.email,
      u.phone,
      NULL              AS status,
      COUNT(b.id)::int  AS total_bookings,
      COALESCE(SUM(b.price), 0) AS total_spent,
      MAX(b.booking_date)       AS last_visit
    FROM  bookings b
    JOIN  users u ON u.id = b.user_id
    WHERE b.venue_id = ${venueId}
      AND b.status  != 'cancelled'
    GROUP BY u.id, u.display_name, u.email, u.phone
    ORDER BY last_visit DESC
    LIMIT  ${limit} OFFSET ${offset};
  `;

  // VenueOS guest customers
  const guestRows = await venueDb`
    SELECT
      'guest'           AS source,
      gc.id::text       AS id,
      gc.name,
      gc.email,
      gc.phone,
      gc.status,
      0                 AS total_bookings,
      0                 AS total_spent,
      gc.created_at     AS last_visit
    FROM  guest_customers gc
    WHERE gc.venue_id = ${venueId}
      AND gc.status  != 'archived'
    ORDER BY gc.created_at DESC
    LIMIT  ${limit} OFFSET ${offset};
  `;

  const allCustomers = [
    ...paceeRows.map((r) => ({
      source:        "pacee",
      id:            r.id,
      name:          r.name,
      email:         r.email,
      phone:         r.phone,
      status:        "active",
      totalBookings: r.total_bookings,
      totalSpent:    Number(r.total_spent),
      lastVisit:     r.last_visit,
    })),
    ...guestRows.map((r) => ({
      source:        "guest",
      id:            r.id,
      name:          r.name,
      email:         r.email,
      phone:         r.phone,
      status:        r.status,
      totalBookings: 0,
      totalSpent:    0,
      lastVisit:     r.last_visit,
    })),
  ];

  return { customers: allCustomers, total: allCustomers.length };
};

// ─────────────────────────────────────────────────────────────
// registerWalkIn
// ─────────────────────────────────────────────────────────────
/**
 * Register a walk-in customer.
 *
 * Flow:
 *   1. Look up PACEE users by phone.
 *   2. If found → upsert venue_customers row.
 *   3. If not   → upsert guest_customers row (unique per venue+phone).
 *
 * Returns { source: 'pacee'|'guest', customer: {...} }
 */
export const registerWalkIn = async (venueId, { name, phone }) => {
  // Check PACEE users for this phone
  let paceeUser = null;
  try {
    const rows = await sql`
      SELECT id, display_name, email, phone FROM users
      WHERE  phone = ${phone} AND deleted_at IS NULL
      LIMIT  1;
    `;
    paceeUser = rows[0] ?? null;
  } catch {
    // PACEE DB unavailable — treat as guest
  }

  if (paceeUser) {
    // Upsert venue_customers row
    const rows = await venueDb`
      INSERT INTO venue_customers (venue_id, user_id, created_at)
      VALUES (${venueId}, ${paceeUser.id}, NOW())
      ON CONFLICT (venue_id, user_id) DO UPDATE SET updated_at = NOW()
      RETURNING *;
    `;
    return {
      source:   "pacee",
      customer: {
        id:    paceeUser.id,
        name:  paceeUser.display_name || name,
        phone: paceeUser.phone,
        email: paceeUser.email,
      },
    };
  }

  // Create or return existing guest customer for this venue+phone
  const existing = await venueDb`
    SELECT id, name, phone, email, status
    FROM   guest_customers
    WHERE  venue_id = ${venueId} AND phone = ${phone}
    LIMIT  1;
  `;
  if (existing[0]) {
    return {
      source:   "guest",
      customer: {
        id:     existing[0].id,
        name:   existing[0].name,
        phone:  existing[0].phone,
        email:  existing[0].email,
        status: existing[0].status,
      },
    };
  }

  // Insert new guest
  const rows = await venueDb`
    INSERT INTO guest_customers (venue_id, name, phone, status)
    VALUES (${venueId}, ${name}, ${phone}, 'active')
    RETURNING id, name, phone, email, status;
  `;
  const r = rows[0];
  return {
    source:   "guest",
    customer: { id: r.id, name: r.name, phone: r.phone, email: r.email, status: r.status },
  };
};

// ─────────────────────────────────────────────────────────────
// updateGuestStatus
// ─────────────────────────────────────────────────────────────
/**
 * Updates a guest customer's status (active | blocked | archived).
 * Scoped to the venue for safety.
 */
export const updateGuestStatus = async (guestId, venueId, status) => {
  const VALID = ["active", "blocked", "archived"];
  if (!VALID.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID.join(", ")}`), { status: 400 });
  }
  const rows = await venueDb`
    UPDATE guest_customers
    SET    status = ${status}, updated_at = NOW()
    WHERE  id       = ${guestId}
      AND  venue_id = ${venueId}
    RETURNING id, name, phone, email, status;
  `;
  return rows[0] ?? null;
};

// ─────────────────────────────────────────────────────────────
// getCustomerBookingHistory  (PACEE bookings)
// ─────────────────────────────────────────────────────────────
export const getCustomerBookingHistory = async (customerId, venueId) => {
  const rows = await venueDb`
    SELECT
      b.id, b.booking_date, b.start_time, b.end_time,
      b.price, b.status, b.created_at, s.name AS sport_name
    FROM  bookings b
    JOIN  sports s ON s.id = b.sport_id
    WHERE b.user_id  = ${customerId}
      AND b.venue_id = ${venueId}
    ORDER BY b.booking_date DESC, b.start_time DESC;
  `;
  return rows.map((r) => ({
    id:          r.id,
    bookingDate: r.booking_date,
    startTime:   r.start_time,
    endTime:     r.end_time,
    price:       Number(r.price),
    status:      r.status,
    createdAt:   r.created_at,
    sportName:   r.sport_name,
  }));
};

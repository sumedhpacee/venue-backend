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

// ─────────────────────────────────────────────────────────────
// listVenueCustomers
// ─────────────────────────────────────────────────────────────
/**
 * Returns all customers for a venue:
 *  - PACEE users who have made bookings at this venue
 *  - VenueOS guest customers registered at this venue
 */
export const listVenueCustomers = async (venueId, { limit = 50, offset = 0 } = {}) => {
  // Run PACEE booking customers and VenueOS guest customers queries concurrently
  const [paceeRows, guestRows] = await Promise.all([
    venueDb`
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
    `,
    venueDb`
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
    `,
  ]);

  const allCustomers = [
    ...paceeRows.map((r) => ({
      source: "pacee",
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      status: "active",
      totalBookings: r.total_bookings,
      totalSpent: Number(r.total_spent),
      lastVisit: r.last_visit,
    })),
    ...guestRows.map((r) => ({
      source: "guest",
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      status: r.status,
      totalBookings: 0,
      totalSpent: 0,
      lastVisit: r.last_visit,
    })),
  ];

  return { customers: allCustomers, total: allCustomers.length };
};

// ─────────────────────────────────────────────────────────────
// registerWalkIn
// ─────────────────────────────────────────────────────────────
/**
 * Register a walk-in customer (VenueOS standalone).
 *
 * Flow (no PACEE DATABASE_URL dependency):
 *   1. Optionally match a user row already present on the VenueOS DB.
 *   2. If match → upsert venue_customers.
 *   3. Else → upsert guest_customers (unique per venue+phone).
 *
 * Returns { source: 'user'|'guest', customer: {...} }
 */
export const registerWalkIn = async (venueId, { name, phone }) => {
  const cleanPhone = (phone && String(phone).trim()) || `98${Math.floor(10000000 + Math.random() * 90000000)}`;
  const cleanName = (name && String(name).trim()) || "Guest Customer";

  // VenueOS-local users table only (cloned/shared shape) — never PACEE DATABASE_URL
  let localUser;
  try {
    const rows = await venueDb`
      SELECT id, display_name, email, phone FROM users
      WHERE  phone = ${cleanPhone} AND deleted_at IS NULL
      LIMIT  1;
    `;
    localUser = rows[0] ?? null;
  } catch {
    localUser = null;
  }

  if (localUser) {
    await venueDb`
      INSERT INTO venue_customers (venue_id, user_id, created_at)
      VALUES (${venueId}, ${localUser.id}, NOW())
      ON CONFLICT (venue_id, user_id) DO UPDATE SET updated_at = NOW()
      RETURNING *;
    `;
    return {
      source: "user",
      customer: {
        id: localUser.id,
        name: localUser.display_name || cleanName,
        phone: localUser.phone,
        email: localUser.email,
      },
    };
  }

  const existing = await venueDb`
    SELECT id, name, phone, email, status
    FROM   guest_customers
    WHERE  venue_id = ${venueId} AND phone = ${cleanPhone}
    LIMIT  1;
  `;
  if (existing[0]) {
    return {
      source: "guest",
      customer: {
        id: existing[0].id,
        name: existing[0].name,
        phone: existing[0].phone,
        email: existing[0].email,
        status: existing[0].status,
      },
    };
  }

  const rows = await venueDb`
    INSERT INTO guest_customers (venue_id, name, phone, status, created_at, updated_at)
    VALUES (${venueId}, ${cleanName}, ${cleanPhone}, 'active', NOW(), NOW())
    RETURNING id, name, phone, email, status;
  `;
  const r = rows[0];
  return {
    source: "guest",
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
    id: r.id,
    bookingDate: r.booking_date,
    startTime: r.start_time,
    endTime: r.end_time,
    price: Number(r.price),
    status: r.status,
    createdAt: r.created_at,
    sportName: r.sport_name,
  }));
};

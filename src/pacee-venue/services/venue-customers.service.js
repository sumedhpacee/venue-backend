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
import { requireIndianMobile } from "../../utils/indianMobile.js";

// ─────────────────────────────────────────────────────────────
// listVenueCustomers
// ─────────────────────────────────────────────────────────────
/**
 * Returns all customers for a venue:
 *  - PACEE users who have made bookings at this venue
 *  - VenueOS guest customers registered at this venue
 */
export const listVenueCustomers = async (
  venueId,
  { limit = 50, offset = 0 } = {},
  db = venueDb,
) => {
  const [rows, countRows] = await Promise.all([
    db`
      WITH venue_user_ids AS (
        SELECT vc.user_id
        FROM venue_customers vc
        WHERE vc.venue_id = ${venueId}
        UNION
        SELECT b.user_id
        FROM bookings b
        WHERE b.venue_id = ${venueId}
          AND b.status != 'cancelled'
      ),
      user_customers AS (
        SELECT
          'pacee'::text AS source,
          u.id::text AS id,
          u.display_name AS name,
          u.email,
          u.phone,
          COALESCE(vc.status, 'active') AS status,
          COUNT(b.id)::int AS total_bookings,
          COALESCE(SUM(b.price), 0) AS total_spent,
          COALESCE(MAX(b.booking_date)::timestamptz, vc.first_seen_at, vc.created_at) AS last_visit
        FROM venue_user_ids vui
        JOIN users u ON u.id = vui.user_id
        LEFT JOIN venue_customers vc
          ON vc.user_id = u.id AND vc.venue_id = ${venueId}
        LEFT JOIN bookings b
          ON b.user_id = u.id
         AND b.venue_id = ${venueId}
         AND b.status != 'cancelled'
        GROUP BY u.id, u.display_name, u.email, u.phone,
                 vc.status, vc.first_seen_at, vc.created_at
      ),
      guest_customers_for_venue AS (
        SELECT
          'guest'::text AS source,
          gc.id::text AS id,
          gc.name,
          gc.email,
          gc.phone,
          gc.status,
          0::int AS total_bookings,
          0::numeric AS total_spent,
          gc.created_at AS last_visit
        FROM guest_customers gc
        WHERE gc.venue_id = ${venueId}
          AND gc.status != 'archived'
      ),
      -- Directory: VenueOS users table rows not already linked via bookings/venue_customers
      -- so desk search can suggest PACEE/local users before their first booking.
      directory_users AS (
        SELECT
          'pacee'::text AS source,
          u.id::text AS id,
          COALESCE(NULLIF(trim(u.display_name), ''), NULLIF(trim(u.phone), ''), 'Customer') AS name,
          u.email,
          u.phone,
          'active'::text AS status,
          0::int AS total_bookings,
          0::numeric AS total_spent,
          u.created_at AS last_visit
        FROM users u
        WHERE u.deleted_at IS NULL
          AND (
            (u.display_name IS NOT NULL AND trim(u.display_name) <> '')
            OR (u.phone IS NOT NULL AND trim(u.phone) <> '')
          )
          AND NOT EXISTS (
            SELECT 1 FROM venue_user_ids vui WHERE vui.user_id = u.id
          )
          AND COALESCE(u.firebase_uid, '') NOT LIKE 'venueos-desk:%'
      ),
      combined AS (
        SELECT * FROM user_customers
        UNION ALL
        SELECT * FROM guest_customers_for_venue
        UNION ALL
        SELECT * FROM directory_users
      )
      SELECT * FROM combined
      ORDER BY last_visit DESC NULLS LAST, name ASC
      LIMIT ${limit} OFFSET ${offset};
    `,
    db`
      WITH venue_user_ids AS (
        SELECT vc.user_id
        FROM venue_customers vc
        WHERE vc.venue_id = ${venueId}
        UNION
        SELECT b.user_id
        FROM bookings b
        WHERE b.venue_id = ${venueId}
          AND b.status != 'cancelled'
      )
      SELECT (
        (SELECT COUNT(*) FROM venue_user_ids) +
        (SELECT COUNT(*) FROM guest_customers gc
         WHERE gc.venue_id = ${venueId} AND gc.status != 'archived') +
        (SELECT COUNT(*) FROM users u
         WHERE u.deleted_at IS NULL
           AND (
             (u.display_name IS NOT NULL AND trim(u.display_name) <> '')
             OR (u.phone IS NOT NULL AND trim(u.phone) <> '')
           )
           AND NOT EXISTS (
             SELECT 1 FROM venue_user_ids vui WHERE vui.user_id = u.id
           )
           AND COALESCE(u.firebase_uid, '') NOT LIKE 'venueos-desk:%')
      )::int AS total;
    `,
  ]);

  const customers = rows.map((r) => ({
      source: r.source,
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      status: r.status || "active",
      totalBookings: Number(r.total_bookings ?? 0),
      totalSpent: Number(r.total_spent ?? 0),
      lastVisit: r.last_visit,
    }));

  return { customers, total: Number(countRows[0]?.total ?? 0) };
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
export const registerWalkIn = async (venueId, { name, phone }, db = venueDb) => {
  const cleanPhone = requireIndianMobile(phone);
  const nationalPhone = cleanPhone.slice(3);
  const cleanName = (name && String(name).trim()) || "Guest Customer";

  // VenueOS-local users table only (cloned/shared shape) — never PACEE DATABASE_URL
  let localUser;
  try {
    const rows = await db`
      SELECT id, display_name, email, phone FROM users
      WHERE regexp_replace(phone, '[^0-9]', '', 'g') IN (${nationalPhone}, ${`91${nationalPhone}`})
        AND deleted_at IS NULL
      LIMIT  1;
    `;
    localUser = rows[0] ?? null;
  } catch {
    localUser = null;
  }

  if (localUser) {
    await db`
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

  const existing = await db`
    SELECT id, name, phone, email, status
    FROM   guest_customers
    WHERE  venue_id = ${venueId}
      AND regexp_replace(phone, '[^0-9]', '', 'g') IN (${nationalPhone}, ${`91${nationalPhone}`})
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

  const rows = await db`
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

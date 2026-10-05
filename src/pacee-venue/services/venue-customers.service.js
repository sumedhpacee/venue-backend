/**
 * ============================================================
 * PACEE-Venue — Customers Service
 * ============================================================
 *
 * DB queries for the venue owner's customer management view.
 *
 * Responsibilities:
 *  - List all customers who have booked this venue
 *  - Get booking history for a specific customer at this venue
 *
 * Read-only: Customers are managed by the consumer app (PACEE main).
 * The venue owner can VIEW customer info but not edit it.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenueCustomers
// ─────────────────────────────────────────────────────────────
/**
 * Returns a list of distinct customers who have ever booked
 * this venue, along with aggregate stats.
 *
 * @param {number} venueId
 * @param {{ limit?: number, offset?: number }} options
 * @returns {Promise<{ customers: object[], total: number }>}
 */
export const getVenueCustomers = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      u.id,
      u.display_name,
      u.email,
      u.phone,
      u.photo_url,
      COUNT(b.id)::int           AS total_bookings,
      COALESCE(SUM(b.price), 0)  AS total_spent,
      MAX(b.booking_date)        AS last_booking
    FROM  bookings b
    JOIN  users u ON u.id = b.user_id
    WHERE b.venue_id = ${venueId}
      AND b.status  != 'cancelled'
    GROUP BY u.id, u.display_name, u.email, u.phone, u.photo_url
    ORDER BY last_booking DESC
    LIMIT  ${limit}
    OFFSET ${offset};
  `;

  const countRows = await venueDb`
    SELECT COUNT(DISTINCT user_id)::int AS total
    FROM   bookings
    WHERE  venue_id = ${venueId}
      AND  status  != 'cancelled';
  `;

  return {
    total: countRows[0]?.total ?? 0,
    customers: rows.map((r) => ({
      id:            r.id,
      displayName:   r.display_name,
      email:         r.email,
      phone:         r.phone,
      photoURL:      r.photo_url,
      totalBookings: r.total_bookings,
      totalSpent:    Number(r.total_spent),
      lastBooking:   r.last_booking,
    })),
  };
};

// ─────────────────────────────────────────────────────────────
// getCustomerBookingHistory
// ─────────────────────────────────────────────────────────────
/**
 * Returns the full booking history for a specific customer
 * at a specific venue.
 *
 * @param {string}  customerId - UUID (users.id)
 * @param {number}  venueId
 * @returns {Promise<object[]>}
 */
export const getCustomerBookingHistory = async (customerId, venueId) => {
  const rows = await venueDb`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.created_at,
      s.name AS sport_name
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

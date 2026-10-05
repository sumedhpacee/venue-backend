/**
 * ============================================================
 * PACEE-Venue — Dashboard Service
 * ============================================================
 *
 * Handles DB queries for the venue dashboard overview page.
 *
 * Responsibilities:
 *  - Fetch today's booking summary (count, revenue)
 *  - Fetch weekly / monthly revenue aggregates
 *  - Fetch occupancy rate for a venue
 *  - Fetch quick stats (total bookings, total customers, avg rating)
 *
 * All functions take `venueId` (number) as their first argument
 * so that ownership is always scoped to a specific venue.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenueDetails
// ─────────────────────────────────────────────────────────────
/**
 * Fetches the full venue profile for the settings / overview page.
 *
 * @param {number} venueId - The venue primary key
 * @returns {Promise<object|null>} Venue row or null if not found
 */
export const getVenueDetails = async (venueId) => {
  const rows = await venueDb`
    SELECT
      v.id,
      v.name,
      v.address,
      v.city,
      v.state,
      v.phone,
      v.description,
      v.open_time,
      v.close_time,
      v.venue_type,
      v.location,
      v.created_at,
      COALESCE(
        json_agg(
          json_build_object('id', s.id, 'name', s.name)
        ) FILTER (WHERE s.id IS NOT NULL),
        '[]'
      ) AS sports
    FROM venues v
    LEFT JOIN venue_sports vs ON vs.venue_id = v.id
    LEFT JOIN sports s ON s.id = vs.sport_id
    WHERE v.id = ${venueId}
      AND v.deleted_at IS NULL
    GROUP BY v.id;
  `;

  if (!rows[0]) return null;

  const r = rows[0];
  return {
    id:          r.id,
    name:        r.name,
    address:     r.address,
    city:        r.city,
    state:       r.state,
    phone:       r.phone,
    description: r.description,
    openTime:    r.open_time,
    closeTime:   r.close_time,
    venueType:   r.venue_type,
    location:    r.location,
    createdAt:   r.created_at,
    sports:      r.sports,
  };
};

// ─────────────────────────────────────────────────────────────
// getDashboardOverview
// ─────────────────────────────────────────────────────────────
/**
 * Returns a summary object used to populate the dashboard
 * overview cards:
 *  - todayBookings  : count of today's non-cancelled bookings
 *  - todayRevenue   : sum of today's booking prices
 *  - weekRevenue    : sum of this calendar-week's bookings
 *  - monthRevenue   : sum of this calendar-month's bookings
 *  - totalCustomers : distinct users who have booked this venue
 *  - averageRating  : average venue feedback rating (1 dp)
 *  - totalReviews   : total feedback rows
 *
 * @param {number} venueId
 * @returns {Promise<object>}
 */
export const getDashboardOverview = async (venueId) => {
  // Today's stats
  const [todayRows, weekRows, monthRows, customerRows, ratingRows] =
    await Promise.all([
      // Today
      venueDb`
        SELECT
          COUNT(*)::int          AS booking_count,
          COALESCE(SUM(price), 0) AS revenue
        FROM bookings
        WHERE venue_id = ${venueId}
          AND booking_date = CURRENT_DATE
          AND status != 'cancelled';
      `,
      // This calendar week (Mon–Sun)
      venueDb`
        SELECT COALESCE(SUM(price), 0) AS revenue
        FROM bookings
        WHERE venue_id = ${venueId}
          AND booking_date >= date_trunc('week', CURRENT_DATE)
          AND status != 'cancelled';
      `,
      // This calendar month
      venueDb`
        SELECT COALESCE(SUM(price), 0) AS revenue
        FROM bookings
        WHERE venue_id = ${venueId}
          AND booking_date >= date_trunc('month', CURRENT_DATE)
          AND status != 'cancelled';
      `,
      // Unique customers
      venueDb`
        SELECT COUNT(DISTINCT user_id)::int AS total
        FROM bookings
        WHERE venue_id = ${venueId}
          AND status != 'cancelled';
      `,
      // Rating
      venueDb`
        SELECT
          COALESCE(ROUND(AVG(rating), 1), 0)::double precision AS avg_rating,
          COUNT(*)::int AS total_reviews
        FROM venue_feedback
        WHERE venue_id = ${venueId};
      `,
    ]);

  return {
    todayBookings:  todayRows[0]?.booking_count ?? 0,
    todayRevenue:   Number(todayRows[0]?.revenue  ?? 0),
    weekRevenue:    Number(weekRows[0]?.revenue    ?? 0),
    monthRevenue:   Number(monthRows[0]?.revenue   ?? 0),
    totalCustomers: customerRows[0]?.total         ?? 0,
    averageRating:  Number(ratingRows[0]?.avg_rating    ?? 0),
    totalReviews:   ratingRows[0]?.total_reviews   ?? 0,
  };
};

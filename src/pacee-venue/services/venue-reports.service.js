/**
 * ============================================================
 * PACEE-Venue — Reports Service
 * ============================================================
 *
 * DB queries for the venue analytics & reports page.
 *
 * Responsibilities:
 *  - Revenue report: daily breakdown for a date range
 *  - Sport popularity: which sports are booked most
 *  - Peak hours: which hours have the highest occupancy
 *  - Monthly summary: aggregated month-over-month data
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getRevenueReport
// ─────────────────────────────────────────────────────────────
/**
 * Returns daily revenue totals within a date range.
 * Useful for rendering a line / bar chart on the reports page.
 *
 * @param {number} venueId
 * @param {string} from  - YYYY-MM-DD
 * @param {string} to    - YYYY-MM-DD
 * @returns {Promise<Array<{ date: string, revenue: number, bookings: number }>>}
 */
export const getRevenueReport = async (venueId, from, to) => {
  const rows = await venueDb`
    SELECT
      booking_date::text        AS date,
      COALESCE(SUM(price), 0)   AS revenue,
      COUNT(*)::int             AS bookings
    FROM  bookings
    WHERE venue_id    = ${venueId}
      AND booking_date >= ${from}::date
      AND booking_date <= ${to}::date
      AND status       != 'cancelled'
    GROUP BY booking_date
    ORDER BY booking_date ASC;
  `;

  return rows.map((r) => ({
    date:     r.date,
    revenue:  Number(r.revenue),
    bookings: r.bookings,
  }));
};

// ─────────────────────────────────────────────────────────────
// getSportPopularity
// ─────────────────────────────────────────────────────────────
/**
 * Returns bookings count per sport for a venue.
 * Helps the owner understand which sports are most popular.
 *
 * @param {number} venueId
 * @param {string} from  - YYYY-MM-DD
 * @param {string} to    - YYYY-MM-DD
 * @returns {Promise<Array<{ sport: string, bookings: number, revenue: number }>>}
 */
export const getSportPopularity = async (venueId, from, to) => {
  const rows = await venueDb`
    SELECT
      s.name                    AS sport,
      COUNT(b.id)::int          AS bookings,
      COALESCE(SUM(b.price), 0) AS revenue
    FROM  bookings b
    JOIN  sports s ON s.id = b.sport_id
    WHERE b.venue_id    = ${venueId}
      AND b.booking_date >= ${from}::date
      AND b.booking_date <= ${to}::date
      AND b.status       != 'cancelled'
    GROUP BY s.name
    ORDER BY bookings DESC;
  `;

  return rows.map((r) => ({
    sport:    r.sport,
    bookings: r.bookings,
    revenue:  Number(r.revenue),
  }));
};

// ─────────────────────────────────────────────────────────────
// getPeakHours
// ─────────────────────────────────────────────────────────────
/**
 * Returns booking counts grouped by start hour.
 * Useful for identifying peak occupancy windows.
 *
 * @param {number} venueId
 * @param {string} from  - YYYY-MM-DD
 * @param {string} to    - YYYY-MM-DD
 * @returns {Promise<Array<{ hour: string, bookings: number }>>}
 */
export const getPeakHours = async (venueId, from, to) => {
  const rows = await venueDb`
    SELECT
      EXTRACT(HOUR FROM start_time)::int AS hour,
      COUNT(*)::int                      AS bookings
    FROM  bookings
    WHERE venue_id    = ${venueId}
      AND booking_date >= ${from}::date
      AND booking_date <= ${to}::date
      AND status       != 'cancelled'
    GROUP BY hour
    ORDER BY hour ASC;
  `;

  return rows.map((r) => ({
    // Format as readable label "08:00 – 09:00"
    hour:     `${String(r.hour).padStart(2, "0")}:00`,
    bookings: r.bookings,
  }));
};

// ─────────────────────────────────────────────────────────────
// getMonthlySummary
// ─────────────────────────────────────────────────────────────
/**
 * Returns the last N months of aggregated revenue and booking
 * counts, for month-over-month comparison cards.
 *
 * @param {number} venueId
 * @param {number} [months=6] - How many past months to include
 * @returns {Promise<Array<{ month: string, revenue: number, bookings: number }>>}
 */
export const getMonthlySummary = async (venueId, months = 6) => {
  const rows = await venueDb`
    SELECT
      TO_CHAR(DATE_TRUNC('month', booking_date), 'YYYY-MM') AS month,
      COALESCE(SUM(price), 0)                               AS revenue,
      COUNT(*)::int                                         AS bookings
    FROM  bookings
    WHERE venue_id    = ${venueId}
      AND booking_date >= (DATE_TRUNC('month', CURRENT_DATE) - (${months - 1} || ' months')::interval)::date
      AND status       != 'cancelled'
    GROUP BY month
    ORDER BY month ASC;
  `;

  return rows.map((r) => ({
    month:    r.month,
    revenue:  Number(r.revenue),
    bookings: r.bookings,
  }));
};

// ─────────────────────────────────────────────────────────────
// getReportSummary
// ─────────────────────────────────────────────────────────────
/**
 * Aggregated venue metrics for a date range (bookings window) plus
 * current snapshot counts (facilities, memberships, open tickets).
 *
 * @param {number} venueId
 * @param {string} from - YYYY-MM-DD
 * @param {string} to   - YYYY-MM-DD
 */
export const getReportSummary = async (venueId, from, to) => {
  const [
    bookingRows,
    cancelledRows,
    revenueRows,
    customerRows,
    facilityRows,
    membershipRows,
    supportRows,
    eventRows,
  ] = await Promise.all([
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM bookings
      WHERE venue_id = ${venueId}
        AND booking_date >= ${from}::date
        AND booking_date <= ${to}::date;
    `,
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM bookings
      WHERE venue_id = ${venueId}
        AND booking_date >= ${from}::date
        AND booking_date <= ${to}::date
        AND status = 'cancelled';
    `,
    venueDb`
      SELECT COALESCE(SUM(price), 0) AS revenue
      FROM bookings
      WHERE venue_id = ${venueId}
        AND booking_date >= ${from}::date
        AND booking_date <= ${to}::date
        AND status != 'cancelled';
    `,
    venueDb`
      SELECT COUNT(DISTINCT user_id)::int AS count
      FROM bookings
      WHERE venue_id = ${venueId}
        AND booking_date >= ${from}::date
        AND booking_date <= ${to}::date
        AND status != 'cancelled'
        AND user_id IS NOT NULL;
    `,
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM facilities
      WHERE venue_id = ${venueId}
        AND status != 'archived';
    `,
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM memberships m
      JOIN membership_plans mp ON mp.id = m.membership_plan_id
      WHERE mp.venue_id = ${venueId}
        AND m.status = 'active';
    `,
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM support_tickets
      WHERE venue_id = ${venueId}
        AND status = 'open';
    `,
    venueDb`
      SELECT COUNT(*)::int AS count
      FROM events
      WHERE venue_id = ${venueId}
        AND created_at >= ${from}::date
        AND created_at < (${to}::date + interval '1 day');
    `,
  ]);

  return {
    from,
    to,
    bookingsCount: bookingRows[0]?.count ?? 0,
    cancelledBookingsCount: cancelledRows[0]?.count ?? 0,
    revenue: Number(revenueRows[0]?.revenue ?? 0),
    distinctCustomers: customerRows[0]?.count ?? 0,
    facilitiesCount: facilityRows[0]?.count ?? 0,
    activeMembershipsCount: membershipRows[0]?.count ?? 0,
    openSupportTicketsCount: supportRows[0]?.count ?? 0,
    eventsCount: eventRows[0]?.count ?? 0,
  };
};

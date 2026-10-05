/**
 * ============================================================
 * PACEE-Venue — Reviews Service
 * ============================================================
 *
 * DB queries for the venue owner's review management view.
 *
 * Responsibilities:
 *  - List all reviews for a venue (with rating, text, customer)
 *  - Allow venue owner to respond to a review
 *
 * Schema reference:
 *   venue_feedback (
 *     id          SERIAL PRIMARY KEY,
 *     venue_id    INTEGER REFERENCES venues(id),
 *     user_id     UUID    REFERENCES users(id),
 *     rating      NUMERIC(2,1) NOT NULL,   -- 1.0 – 5.0
 *     comment     TEXT,
 *     response    TEXT,                    -- venue owner's reply
 *     created_at  TIMESTAMPTZ DEFAULT NOW(),
 *     updated_at  TIMESTAMPTZ DEFAULT NOW()
 *   )
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenueReviews
// ─────────────────────────────────────────────────────────────
/**
 * Returns paginated reviews for a venue, newest first.
 *
 * @param {number} venueId
 * @param {{ limit?: number, offset?: number }} options
 * @returns {Promise<{ reviews: object[], total: number, averageRating: number }>}
 */
export const getVenueReviews = async (venueId, { limit = 20, offset = 0 } = {}) => {
  const [rows, statsRows] = await Promise.all([
    venueDb`
      SELECT
        vf.id,
        vf.rating,
        vf.comment,
        vf.response,
        vf.created_at,
        u.id           AS user_id,
        u.display_name AS customer_name,
        u.photo_url    AS customer_photo
      FROM  venue_feedback vf
      JOIN  users u ON u.id = vf.user_id
      WHERE vf.venue_id = ${venueId}
      ORDER BY vf.created_at DESC
      LIMIT  ${limit}
      OFFSET ${offset};
    `,
    venueDb`
      SELECT
        COUNT(*)::int                                       AS total,
        COALESCE(ROUND(AVG(rating), 1), 0)::double precision AS avg_rating
      FROM venue_feedback
      WHERE venue_id = ${venueId};
    `,
  ]);

  return {
    total:         statsRows[0]?.total      ?? 0,
    averageRating: Number(statsRows[0]?.avg_rating ?? 0),
    reviews: rows.map((r) => ({
      id:             r.id,
      rating:         Number(r.rating),
      comment:        r.comment,
      response:       r.response,
      createdAt:      r.created_at,
      userId:         r.user_id,
      customerName:   r.customer_name,
      customerPhoto:  r.customer_photo,
    })),
  };
};

// ─────────────────────────────────────────────────────────────
// respondToReview
// ─────────────────────────────────────────────────────────────
/**
 * Saves the venue owner's response to a review.
 * Scoped to the venue to prevent cross-venue tampering.
 *
 * @param {number} reviewId
 * @param {number} venueId
 * @param {string} response - The owner's reply text
 * @returns {Promise<boolean>} true if updated, false if review not found
 */
export const respondToReview = async (reviewId, venueId, response) => {
  const rows = await venueDb`
    UPDATE venue_feedback
    SET    response   = ${response},
           updated_at = NOW()
    WHERE  id       = ${reviewId}
      AND  venue_id = ${venueId}
    RETURNING id;
  `;
  return rows.length > 0;
};

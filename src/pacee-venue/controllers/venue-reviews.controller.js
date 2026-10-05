/**
 * ============================================================
 * PACEE-Venue — Reviews Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue owner's review management.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/reviews):
 *   GET  /           → listReviews     (paginated review list)
 *   POST /:id/reply  → replyToReview   (owner responds to a review)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getVenueReviews,
  respondToReview,
}                        from "../services/venue-reviews.service.js";

// ─────────────────────────────────────────────────────────────
// Helper: resolveVenueId
// ─────────────────────────────────────────────────────────────
const resolveVenueId = async (userId) => {
  const rows = await venueDb`
    SELECT id FROM venues WHERE owner_id = ${userId} AND deleted_at IS NULL LIMIT 1;
  `;
  return rows[0]?.id ?? null;
};

// ─────────────────────────────────────────────────────────────
// GET /reviews
// ─────────────────────────────────────────────────────────────
/**
 * Returns paginated reviews for the venue.
 *
 * Query params:
 *   limit  - default 20
 *   offset - default 0
 *
 * Response: { reviews: [...], total: number, averageRating: number }
 */
export const listReviews = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const limit  = Math.min(parseInt(req.query.limit  ?? 20, 10), 100);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);

    const result = await getVenueReviews(venueId, { limit, offset });
    return res.json(result);
  } catch (err) {
    console.error("List reviews error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch reviews" });
  }
};

// ─────────────────────────────────────────────────────────────
// POST /reviews/:id/reply
// ─────────────────────────────────────────────────────────────
/**
 * Saves the venue owner's reply to a review.
 *
 * Body: { response: string }
 * Response: { message: "Response saved" }
 */
export const replyToReview = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const reviewId = parseInt(req.params.id, 10);
    if (!Number.isFinite(reviewId) || reviewId < 1) {
      return res.status(400).json({ error: "Invalid review ID" });
    }

    const { response } = req.body;
    if (!response || !response.trim()) {
      return res.status(400).json({ error: "Response text is required" });
    }

    const saved = await respondToReview(reviewId, venueId, response.trim());
    if (!saved) return res.status(404).json({ error: "Review not found" });

    return res.json({ message: "Response saved successfully" });
  } catch (err) {
    console.error("Reply to review error:", err);
    return res.status(500).json({ error: err.message || "Failed to save response" });
  }
};

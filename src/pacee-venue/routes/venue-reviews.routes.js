/**
 * ============================================================
 * PACEE-Venue — Reviews Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/reviews
 *
 * Endpoints:
 *   GET  /           → Paginated review list (+ average rating)
 *   POST /:id/reply  → Venue owner's reply to a review
 * ============================================================
 */

import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  listReviews,
  replyToReview,
}                       from "../controllers/venue-reviews.controller.js";

const router = express.Router();

router.use(requireVenueAuth);

router.get("/",             listReviews);
router.post("/:id/reply",   replyToReview);

export default router;

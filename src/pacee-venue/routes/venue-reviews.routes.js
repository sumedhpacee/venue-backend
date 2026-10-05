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

import express          from "express";
import { requireAuth }  from "../../middleware/auth.middleware.js";
import {
  listReviews,
  replyToReview,
}                       from "../controllers/venue-reviews.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/",             listReviews);
router.post("/:id/reply",   replyToReview);

export default router;

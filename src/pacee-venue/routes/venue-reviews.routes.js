import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listReviews,
  replyToReview,
} from "../controllers/venue-reviews.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("venue.read", "reports.read"), listReviews);
router.post("/:id/reply", requirePermission("reviews.reply"), replyToReview);

export default router;

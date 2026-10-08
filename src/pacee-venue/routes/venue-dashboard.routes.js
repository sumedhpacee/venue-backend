/**
 * ============================================================
 * PACEE-Venue — Dashboard Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard
 *
 * All routes require Firebase authentication (requireAuth).
 *
 * Endpoints:
 *   GET  /overview  → Dashboard overview stats (today, week, month)
 *   GET  /venue     → Venue profile details
 *   PUT  /venue     → Update venue profile
 * ============================================================
 */

import express                from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  getOverview,
  getVenueProfile,
  updateVenueProfile,
}                        from "../controllers/venue-dashboard.controller.js";

const router = express.Router();

// Apply auth to all dashboard routes
router.use(requireVenueAuth);

router.get("/overview", getOverview);
router.get("/venue",    getVenueProfile);
router.put("/venue",    updateVenueProfile);

export default router;

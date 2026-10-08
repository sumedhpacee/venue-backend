/**
 * ============================================================
 * PACEE-Venue — Calendar Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/calendar
 *
 * Endpoints:
 *   GET /slots?date=YYYY-MM-DD         → Hourly slot view for a day
 *   GET /month?year=YYYY&month=M       → Monthly occupancy heat-map
 * ============================================================
 */

import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  getDaySlots,
  getMonthView,
}                       from "../controllers/venue-calendar.controller.js";

const router = express.Router();

router.use(requireVenueAuth);

router.get("/slots", getDaySlots);
router.get("/month", getMonthView);

export default router;

/**
 * ============================================================
 * PACEE-Venue — Reports Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/reports
 *
 * All endpoints accept from/to date range query params unless noted.
 *
 * Endpoints:
 *   GET /revenue?from=YYYY-MM-DD&to=YYYY-MM-DD    → Daily revenue
 *   GET /sports?from=YYYY-MM-DD&to=YYYY-MM-DD     → Sport popularity
 *   GET /peak-hours?from=YYYY-MM-DD&to=YYYY-MM-DD → Peak hour distribution
 *   GET /monthly?months=N                          → Month-over-month summary
 * ============================================================
 */

import express          from "express";
import { requireAuth }  from "../../middleware/auth.middleware.js";
import {
  getRevenue,
  getSports,
  getPeakHoursController,
  getMonthly,
}                       from "../controllers/venue-reports.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/revenue",    getRevenue);
router.get("/sports",     getSports);
router.get("/peak-hours", getPeakHoursController);
router.get("/monthly",    getMonthly);

export default router;

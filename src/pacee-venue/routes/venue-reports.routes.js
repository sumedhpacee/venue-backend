import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getRevenue,
  getSports,
  getPeakHoursController,
  getMonthly,
  getSummary,
} from "../controllers/venue-reports.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess, requirePermission("reports.read"));

router.get("/summary", getSummary);
router.get("/revenue", getRevenue);
router.get("/sports", getSports);
router.get("/peak-hours", getPeakHoursController);
router.get("/monthly", getMonthly);

export default router;

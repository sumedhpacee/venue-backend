import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getDaySlots,
  getMonthView,
} from "../controllers/venue-calendar.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess, requirePermission("bookings.read", "facilities.read"));

router.get("/slots", getDaySlots);
router.get("/month", getMonthView);

export default router;

/**
 * ============================================================
 * PACEE-Venue — Bookings Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/bookings
 *
 * Endpoints:
 *   GET    /       → List all venue bookings (filterable, paginated)
 *   GET    /:id    → Get single booking detail
 *   DELETE /:id    → Cancel a booking (venue-initiated)
 * ============================================================
 */

import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  listBookings,
  getBooking,
  cancelBooking,
}                       from "../controllers/venue-bookings.controller.js";

const router = express.Router();

// All booking management routes require authentication
router.use(requireVenueAuth);

router.get("/",    listBookings);
router.get("/:id", getBooking);
router.delete("/:id", cancelBooking);

export default router;

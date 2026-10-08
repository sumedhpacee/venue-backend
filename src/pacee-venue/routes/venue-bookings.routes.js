import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listBookings,
  getBooking,
  cancelBooking,
  createBooking,
} from "../controllers/venue-bookings.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("bookings.read"), listBookings);
router.post("/", requirePermission("bookings.create"), createBooking);
router.get("/:id", requirePermission("bookings.read"), getBooking);
router.delete("/:id", requirePermission("bookings.cancel"), cancelBooking);

export default router;

import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  getBookingPayments,
  createRefund,
} from "../controllers/venue-payments.controller.js";

const router = express.Router();
router.use(requireVenueAuth);

router.get("/bookings/:bookingId/payments",  getBookingPayments);
router.post("/bookings/:bookingId/refund",   createRefund);

export default router;

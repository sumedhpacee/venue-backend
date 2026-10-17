import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getVenueRefunds,
  getBookingPayments,
  createRefund,
  getVenuePayments,
  postVenuePayment,
  getPaymentAllocations,
  postPaymentAllocation,
  patchPaymentDetails,
  getSinglePayment,
  createRazorpayOrder,
  verifyRazorpayPayment,
} from "../controllers/venue-payments.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/refunds", requirePermission("payments.read"), getVenueRefunds);
router.get("/bookings/:bookingId/payments", requirePermission("payments.read"), getBookingPayments);
router.post("/bookings/:bookingId/refund", requirePermission("payments.refund"), createRefund);

router.get("/", requirePermission("payments.read"), getVenuePayments);
router.post("/", requirePermission("payments.allocate"), postVenuePayment);
router.get("/:paymentId/allocations", requirePermission("payments.read"), getPaymentAllocations);
router.post("/:paymentId/allocations", requirePermission("payments.allocate"), postPaymentAllocation);
router.patch(
  "/:paymentId/details",
  requirePermission("payments.read", "payments.allocate"),
  patchPaymentDetails
);

// ── Razorpay checkout ─────────────────────────────────────────
router.post("/razorpay/order",  requirePermission("payments.allocate"), createRazorpayOrder);
router.post("/razorpay/verify", requirePermission("payments.allocate"), verifyRazorpayPayment);

router.get("/:paymentId", requirePermission("payments.read"), getSinglePayment);

export default router;

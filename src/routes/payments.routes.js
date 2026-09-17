import express from "express";
import {
  postCreatePaymentOrder,
  postVerifyPayment,
  postRazorpayWebhook,
} from "../controllers/payments.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  createPaymentOrderLimiter,
  verifyPaymentLimiter,
  webhookLimiter,
} from "../middleware/rateLimit.middleware.js";

const router = express.Router();

// Mounted at /api/v1 root (see app.js) so this one file can own both the
// user-facing, booking-scoped endpoints and the Razorpay-facing webhook,
// which need different auth: requireAuth per-route below, not a router-wide
// router.use(requireAuth) — the webhook is never called with a Firebase token.

/**
 * @swagger
 * /api/v1/bookings/{id}/create-payment-order:
 *   post:
 *     summary: Create a Razorpay order for a booking's stored price
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Booking ID
 *     responses:
 *       201:
 *         description: Razorpay order created
 *       400:
 *         description: Invalid booking ID or booking is cancelled
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Booking not found
 *       409:
 *         description: Booking has already been paid for
 *       500:
 *         description: Server error
 */
router.post(
  "/bookings/:id/create-payment-order",
  requireAuth,
  createPaymentOrderLimiter,
  postCreatePaymentOrder,
);

/**
 * @swagger
 * /api/v1/bookings/{id}/verify-payment:
 *   post:
 *     summary: Verify a Razorpay checkout result and mark the booking as paid
 *     tags: [Payments]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Booking ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [razorpay_order_id, razorpay_payment_id, razorpay_signature]
 *             properties:
 *               razorpay_order_id:
 *                 type: string
 *               razorpay_payment_id:
 *                 type: string
 *               razorpay_signature:
 *                 type: string
 *     responses:
 *       200:
 *         description: Payment verified and booking marked as paid
 *       400:
 *         description: Missing fields, no matching payment order, or signature verification failed
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Booking not found
 *       500:
 *         description: Server error
 */
router.post("/bookings/:id/verify-payment", requireAuth, verifyPaymentLimiter, postVerifyPayment);

/**
 * @swagger
 * /api/v1/payments/webhook:
 *   post:
 *     summary: Razorpay webhook (payment.captured) — fallback confirmation if the client never calls verify-payment
 *     tags: [Payments]
 *     requestBody:
 *       required: true
 *       description: Raw Razorpay webhook payload. Authenticated via the X-Razorpay-Signature header, not a bearer token.
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Webhook processed (or acknowledged as a no-op event)
 *       400:
 *         description: Missing/invalid signature or malformed payload
 *       500:
 *         description: Server error or webhook not configured
 */
router.post("/payments/webhook", webhookLimiter, postRazorpayWebhook);

export default router;

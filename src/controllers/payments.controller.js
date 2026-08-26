import {
  createPaymentOrder,
  verifyPayment,
  verifyWebhookSignature,
  markOrderPaidFromWebhook,
} from "../services/payments.service.js";

const BOOKING_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postCreatePaymentOrder = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    if (!BOOKING_ID_RE.test(id)) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const order = await createPaymentOrder(id, userId);
    return res.status(201).json({ order });
  } catch (err) {
    if (err.message === "BOOKING_NOT_FOUND") {
      return res.status(404).json({ error: "Booking not found" });
    }
    if (err.message === "BOOKING_CANCELLED") {
      return res.status(400).json({ error: "Cannot pay for a cancelled booking" });
    }
    if (err.message === "ALREADY_PAID") {
      return res.status(409).json({ error: "This booking has already been paid for" });
    }
    if (err.message === "Razorpay is not configured") {
      console.error("Create payment order error: Razorpay is not configured");
      return res.status(500).json({ error: "Payment gateway is not configured" });
    }
    console.error("Create payment order error:", err);
    return res.status(500).json({ error: err.message || "Failed to create payment order" });
  }
};

export const postVerifyPayment = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    if (!BOOKING_ID_RE.test(id)) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({
        error: "razorpay_order_id, razorpay_payment_id, and razorpay_signature are required",
      });
    }

    const result = await verifyPayment(id, userId, {
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
    });

    return res.json({ payment: result });
  } catch (err) {
    if (err.message === "BOOKING_NOT_FOUND") {
      return res.status(404).json({ error: "Booking not found" });
    }
    if (err.message === "PAYMENT_ORDER_NOT_FOUND") {
      return res.status(400).json({ error: "No matching payment order found for this booking" });
    }
    if (err.message === "INVALID_SIGNATURE") {
      return res.status(400).json({ error: "Payment verification failed" });
    }
    if (err.message === "RAZORPAY_NOT_CONFIGURED") {
      console.error("Verify payment error: Razorpay is not configured");
      return res.status(500).json({ error: "Payment gateway is not configured" });
    }
    console.error("Verify payment error:", err);
    return res.status(500).json({ error: err.message || "Failed to verify payment" });
  }
};

/**
 * Razorpay webhook: fallback confirmation path for payment.captured, in case
 * the client never calls verify-payment (app closed / network dropped right
 * after a successful checkout). Not user-authenticated — the webhook
 * signature over the raw body is the authentication for this endpoint.
 */
export const postRazorpayWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];
    if (!signature || !req.rawBody) {
      return res.status(400).json({ error: "Missing webhook signature or body" });
    }

    let isValid;
    try {
      isValid = verifyWebhookSignature(req.rawBody, signature);
    } catch (err) {
      if (err.message === "RAZORPAY_WEBHOOK_NOT_CONFIGURED") {
        console.error("Razorpay webhook error: RAZORPAY_WEBHOOK_SECRET is not configured");
        return res.status(500).json({ error: "Webhook is not configured" });
      }
      throw err;
    }

    if (!isValid) {
      console.warn(
        "Razorpay webhook signature verification failed — possible spoofed webhook call",
      );
      return res.status(400).json({ error: "Invalid webhook signature" });
    }

    const event = req.body?.event;
    if (event !== "payment.captured") {
      // Acknowledge so Razorpay doesn't retry events we don't act on.
      return res.status(200).json({ received: true });
    }

    const paymentEntity = req.body?.payload?.payment?.entity;
    const orderId = paymentEntity?.order_id;
    const paymentId = paymentEntity?.id;
    if (!orderId || !paymentId) {
      return res.status(400).json({ error: "Malformed webhook payload" });
    }

    try {
      await markOrderPaidFromWebhook({ orderId, paymentId });
    } catch (err) {
      if (err.message === "PAYMENT_ORDER_NOT_FOUND") {
        console.warn(`Webhook payment.captured for unrecognized order: ${orderId}`);
        return res.status(200).json({ received: true });
      }
      throw err;
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("Razorpay webhook error:", err);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
};

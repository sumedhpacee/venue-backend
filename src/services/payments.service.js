import crypto from "node:crypto";
import { sql } from "../config/db.js";
import { getRazorpayClient } from "../config/razorpay.js";
import { rupeesToPaise } from "../utils/currency.js";

const getOwnedBooking = async (bookingId, userId) => {
  const rows = await sql`
    SELECT id, price, status, payment_status
    FROM bookings
    WHERE id = ${bookingId} AND user_id = ${userId}
  `;
  return rows[0] || null;
};

/**
 * Creates a Razorpay order for a booking's stored price (never a
 * client-supplied amount) and records it as a 'created' payment attempt.
 */
export const createPaymentOrder = async (bookingId, userId) => {
  const booking = await getOwnedBooking(bookingId, userId);
  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }
  if (booking.status === "cancelled") {
    throw new Error("BOOKING_CANCELLED");
  }
  if (booking.payment_status === "paid") {
    throw new Error("ALREADY_PAID");
  }

  const amountInRupees = Number(booking.price);
  const amountInPaise = rupeesToPaise(amountInRupees);

  const razorpay = getRazorpayClient();
  const order = await razorpay.orders.create({
    amount: amountInPaise,
    currency: "INR",
    receipt: `booking_${bookingId}`,
    notes: { bookingId, userId },
  });

  await sql`
    INSERT INTO payments (booking_id, razorpay_order_id, amount, currency, status)
    VALUES (${bookingId}, ${order.id}, ${amountInRupees}, 'INR', 'created')
  `;

  return {
    orderId: order.id,
    amount: amountInPaise,
    currency: "INR",
    keyId: process.env.RAZORPAY_KEY_ID,
  };
};

/**
 * Verifies a Razorpay checkout result server-side before trusting it.
 *
 * Signature check matches Razorpay's own algorithm exactly (confirmed by
 * reading their SDK's source: node_modules/razorpay/dist/utils/razorpay-utils.js,
 * function validatePaymentVerification — HMAC-SHA256 of
 * `${order_id}|${payment_id}` using the account's key secret, compared to the
 * signature). That helper isn't exported from the package's public entry
 * point (only validateWebhookSignature is), so the HMAC is reproduced here
 * directly; the only deviation is using crypto.timingSafeEqual instead of
 * the SDK's plain `===`, which avoids a timing side-channel on the comparison.
 */
export const verifyPayment = async (
  bookingId,
  userId,
  { razorpayOrderId, razorpayPaymentId, razorpaySignature },
) => {
  const booking = await getOwnedBooking(bookingId, userId);
  if (!booking) {
    throw new Error("BOOKING_NOT_FOUND");
  }

  const paymentRows = await sql`
    SELECT id, status FROM payments
    WHERE booking_id = ${bookingId}
      AND razorpay_order_id = ${razorpayOrderId}
  `;
  const payment = paymentRows[0];
  if (!payment) {
    throw new Error("PAYMENT_ORDER_NOT_FOUND");
  }
  if (payment.status === "paid") {
    // Already verified — by this call, a client retry, or the payment.captured
    // webhook racing ahead of it. Return the same success shape idempotently
    // instead of re-running the HMAC check and the UPDATEs.
    return { status: "paid" };
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    throw new Error("RAZORPAY_NOT_CONFIGURED");
  }

  const expectedSignature = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSignature, "hex");
  const actualBuf = Buffer.from(String(razorpaySignature || ""), "hex");

  const isValid =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!isValid) {
    await sql`
      UPDATE payments SET status = 'failed', updated_at = NOW()
      WHERE id = ${payment.id}
    `;
    console.warn(
      `Payment signature verification failed — possible fraud attempt. booking=${bookingId} user=${userId} order=${razorpayOrderId}`,
    );
    throw new Error("INVALID_SIGNATURE");
  }

  await sql.transaction([
    sql`
      UPDATE payments
      SET razorpay_payment_id = ${razorpayPaymentId},
          razorpay_signature = ${razorpaySignature},
          status = 'paid',
          updated_at = NOW()
      WHERE id = ${payment.id}
    `,
    sql`
      UPDATE bookings
      SET payment_status = 'paid', updated_at = NOW()
      WHERE id = ${bookingId}
    `,
  ]);

  return { status: "paid" };
};

/**
 * Verifies a Razorpay webhook call is genuinely from Razorpay: HMAC-SHA256 of
 * the exact raw request body, using the webhook secret configured in the
 * Razorpay Dashboard (Settings → Webhooks) — a different secret from
 * RAZORPAY_KEY_SECRET. Same algorithm as validateWebhookSignature in
 * Razorpay's SDK source, same timingSafeEqual reasoning as verifyPayment above.
 */
export const verifyWebhookSignature = (rawBody, signature) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new Error("RAZORPAY_WEBHOOK_NOT_CONFIGURED");
  }

  const expectedSignature = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSignature, "hex");
  const actualBuf = Buffer.from(String(signature || ""), "hex");

  return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
};

/**
 * Fallback path for when a payment succeeds on Razorpay's side but the client
 * never calls verify-payment (closed app, network drop right after checkout).
 * Only called after verifyWebhookSignature has already authenticated the
 * request — the webhook signature covering the whole payload is the auth
 * here, there's no separate per-payment signature field like the client flow.
 */
export const markOrderPaidFromWebhook = async ({ orderId, paymentId }) => {
  const rows = await sql`
    SELECT id, booking_id, status FROM payments WHERE razorpay_order_id = ${orderId}
  `;
  const payment = rows[0];
  if (!payment) {
    throw new Error("PAYMENT_ORDER_NOT_FOUND");
  }
  if (payment.status === "paid") {
    return { status: "paid", alreadyProcessed: true };
  }

  await sql.transaction([
    sql`
      UPDATE payments
      SET razorpay_payment_id = ${paymentId}, status = 'paid', updated_at = NOW()
      WHERE id = ${payment.id}
    `,
    sql`
      UPDATE bookings
      SET payment_status = 'paid', updated_at = NOW()
      WHERE id = ${payment.booking_id}
    `,
  ]);

  return { status: "paid", alreadyProcessed: false };
};

/**
 * ============================================================
 * VenueOS — Refunds & Payments Service (Rules 11, 12, 34, 35)
 * ============================================================
 *
 * Business rules:
 *  - Refund only if booking utilization is >= 24 hours away
 *  - Refund amount <= paid/captured payment amount
 *  - Only payments with status 'paid' can be refunded
 *  - Multiple payment attempts are allowed (one booking, many payments.booking_id rows)
 *  - At most one 'paid' payment per booking drives the booking as paid
 *  - Do NOT change bookings.payment_status from here — use refunds table
 *  - payment_allocations = internal split of one payment for one booking
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// listBookingPayments
// ─────────────────────────────────────────────────────────────
export const listBookingPayments = async (bookingId, venueId) => {
  // Verify booking belongs to venue
  const booking = await venueDb`
    SELECT id, booking_date, start_time FROM bookings
    WHERE id = ${bookingId} AND venue_id = ${venueId} LIMIT 1;
  `;
  if (!booking[0]) return null;

  const rows = await venueDb`
    SELECT id, amount, status, razorpay_order_id, created_at
    FROM   payments
    WHERE  booking_id = ${bookingId}
    ORDER  BY created_at DESC;
  `;
  return rows.map((r) => ({
    id:             r.id,
    amount:         Number(r.amount),
    status:         r.status,
    razorpayOrderId: r.razorpay_order_id,
    createdAt:      r.created_at,
  }));
};

// ─────────────────────────────────────────────────────────────
// requestRefund  (Rule 11)
// ─────────────────────────────────────────────────────────────
/**
 * Creates a refund record for a booking.
 *
 * Validations:
 *  1. Booking must belong to this venue.
 *  2. Booking utilization date+time must be >= 24 hours away.
 *  3. There must be a 'paid' payment for the booking.
 *  4. refundAmount <= paid payment amount.
 *  5. Total refunds for this booking <= paid amount (Rule 35).
 *
 * Does NOT change bookings.payment_status.
 *
 * @param {string} bookingId  - UUID
 * @param {number} venueId
 * @param {number} amount     - refund amount
 * @param {string} [reason]   - optional
 */
export const requestRefund = async (bookingId, venueId, amount, reason) => {
  // 1. Fetch booking
  const bookingRows = await venueDb`
    SELECT id, booking_date, start_time, status
    FROM   bookings
    WHERE  id = ${bookingId} AND venue_id = ${venueId}
    LIMIT  1;
  `;
  if (!bookingRows[0]) {
    throw Object.assign(new Error("Booking not found"), { status: 404 });
  }
  const booking = bookingRows[0];

  // 2. 24-hour cutoff check
  const utilizationAt = new Date(`${booking.booking_date}T${booking.start_time}`);
  const now           = new Date();
  const hoursUntil    = (utilizationAt - now) / 3_600_000;
  if (hoursUntil < 24) {
    throw Object.assign(
      new Error("Refunds are only allowed at least 24 hours before the booking start time."),
      { status: 422 }
    );
  }

  // 3. Find the paid payment
  const paidPayments = await venueDb`
    SELECT id, amount FROM payments
    WHERE  booking_id = ${bookingId} AND status = 'paid'
    ORDER  BY created_at DESC LIMIT 1;
  `;
  if (!paidPayments[0]) {
    throw Object.assign(new Error("No paid payment found for this booking."), { status: 422 });
  }
  const paidPayment     = paidPayments[0];
  const paidAmount      = Number(paidPayment.amount);
  const refundAmount    = Number(amount);

  if (refundAmount <= 0) {
    throw Object.assign(new Error("Refund amount must be positive."), { status: 400 });
  }

  // 4+5. Check refund amount vs paid amount and existing refunds
  const existingRefunds = await venueDb`
    SELECT COALESCE(SUM(amount), 0)::numeric AS total
    FROM   refunds
    WHERE  payment_id = ${paidPayment.id};
  `;
  const alreadyRefunded = Number(existingRefunds[0].total);
  if (refundAmount + alreadyRefunded > paidAmount) {
    throw Object.assign(
      new Error(`Total refunds (${refundAmount + alreadyRefunded}) cannot exceed paid amount (${paidAmount}).`),
      { status: 422 }
    );
  }

  // Create refund record
  const rows = await venueDb`
    INSERT INTO refunds (payment_id, amount, reason, status, created_at)
    VALUES (${paidPayment.id}, ${refundAmount}, ${reason ?? null}, 'requested', NOW())
    RETURNING id, payment_id, amount, status, reason, created_at;
  `;
  const r = rows[0];
  return {
    id:        r.id,
    paymentId: r.payment_id,
    amount:    Number(r.amount),
    status:    r.status,
    reason:    r.reason,
    createdAt: r.created_at,
  };
};

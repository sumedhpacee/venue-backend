/**
 * VenueOS — Payments Controller
 * Routes: /api/v1/venue-dashboard/payments
 */

import {
  listVenuePayments,
  getPayment,
  upsertPaymentDetails,
  createVenuePayment,
  listPaymentAllocations,
  allocatePayment,
  listVenueRefunds,
  listBookingPayments,
  requestRefund,
} from "../services/venue-payments.service.js";
import { getBookingById } from "../services/venue-bookings.service.js";
import { rupeesToPaise } from "../../utils/currency.js";
import crypto from "crypto";
import { getRazorpayClient } from "../../config/razorpay.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const getVenuePayments = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);
    const payments = await listVenuePayments(access.venueId, { limit, offset });
    return res.json({ payments });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postVenuePayment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const { customerName, bookingId, amount, paymentMethod, reference, notes } = req.body || {};
    const payment = await createVenuePayment(access.venueId, req.staffAccountId, {
      customerName, bookingId, amount, paymentMethod, reference, notes,
    });
    return res.status(201).json({ payment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getSinglePayment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const payment = await getPayment(req.params.paymentId, access.venueId);
    if (!payment) return res.status(404).json({ error: "Payment not found" });
    return res.json({ payment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchPaymentDetails = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    if (!req.staffAccountId) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }
    const { reconciliationStatus, proofReference, notes } = req.body || {};
    const payment = await upsertPaymentDetails(
      req.params.paymentId,
      access.venueId,
      req.staffAccountId,
      { reconciliationStatus, proofReference, notes }
    );
    return res.json({ payment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getPaymentAllocations = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const allocations = await listPaymentAllocations(req.params.paymentId, access.venueId);
    if (allocations === null) return res.status(404).json({ error: "Payment not found" });
    return res.json({ allocations });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postPaymentAllocation = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const { bookingId, amount } = req.body || {};
    if (!bookingId) return res.status(400).json({ error: "bookingId is required" });
    if (amount == null) return res.status(400).json({ error: "amount is required" });
    const allocation = await allocatePayment(req.params.paymentId, access.venueId, {
      bookingId,
      amount,
    });
    return res.status(201).json({ allocation });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getVenueRefunds = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const refunds = await listVenueRefunds(access.venueId);
    return res.json({ refunds });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getBookingPayments = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const payments = await listBookingPayments(req.params.bookingId, access.venueId);
    if (payments === null) return res.status(404).json({ error: "Booking not found" });
    return res.json({ payments });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createRefund = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const { amount, reason } = req.body;
    if (!amount) return res.status(400).json({ error: "amount is required" });
    const refund = await requestRefund(req.params.bookingId, access.venueId, amount, reason);
    return res.status(201).json({ refund });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

/* ── Razorpay checkout helpers ──────────────────────────────────── */

/**
 * POST /api/v1/venue-dashboard/payments/razorpay/order
 * Body: { bookingId } — amount comes from bookings.price (rupees → paise once).
 * Client amount is ignored when bookingId is present; bookingId is required.
 */
export const createRazorpayOrder = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const { currency = "INR", receipt, bookingId } = req.body || {};
    if (!bookingId) {
      return res.status(400).json({ error: "bookingId is required" });
    }

    const booking = await getBookingById(bookingId, access.venueId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found for this venue" });
    }
    const priceRupees = Number(booking.price);
    if (!Number.isFinite(priceRupees) || priceRupees <= 0) {
      return res.status(400).json({ error: "Booking has no chargeable price" });
    }

    const rzp = getRazorpayClient();
    const amountPaise = rupeesToPaise(priceRupees);
    const orderReceipt = receipt || `venue_${access.venueId}_${bookingId}`;

    const order = await rzp.orders.create({
      amount: amountPaise,
      currency,
      receipt: orderReceipt,
      notes: {
        venueId:   String(access.venueId),
        bookingId: String(bookingId),
      },
    });

    return res.json({
      order: {
        id:       order.id,
        amount:   order.amount,
        currency: order.currency,
        receipt:  order.receipt,
      },
    });
  } catch (err) {
    console.error("Razorpay createOrder error:", err.message);
    return res.status(err.status || 500).json({ error: err.message });
  }
};

/**
 * POST /api/v1/venue-dashboard/payments/razorpay/verify
 * Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId }
 * Verifies HMAC; persists using Razorpay order amount/100; must match booking.price.
 */
export const verifyRazorpayPayment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId } = req.body || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: "razorpay_order_id, razorpay_payment_id and razorpay_signature are required" });
    }
    if (!bookingId) {
      return res.status(400).json({ error: "bookingId is required" });
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return res.status(500).json({ error: "Razorpay not configured on server" });
    }

    // Verify HMAC-SHA256 signature
    const body     = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expected = crypto.createHmac("sha256", keySecret).update(body).digest("hex");
    const actual   = Buffer.from(String(razorpay_signature), "hex");
    const exp      = Buffer.from(expected, "hex");

    if (actual.length !== exp.length || !crypto.timingSafeEqual(actual, exp)) {
      return res.status(400).json({ error: "Payment signature verification failed" });
    }

    const booking = await getBookingById(bookingId, access.venueId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found for this venue" });
    }

    const rzp   = getRazorpayClient();
    const order = await rzp.orders.fetch(razorpay_order_id);
    const amountRupees = Number(order.amount) / 100;
    const bookingPrice = Number(booking.price);
    if (!Number.isFinite(amountRupees) || Math.abs(amountRupees - bookingPrice) > 0.009) {
      return res.status(400).json({
        error: `Razorpay order amount (${amountRupees}) does not match booking price (${bookingPrice})`,
      });
    }

    const payment = await createVenuePayment(access.venueId, req.staffAccountId, {
      customerName:  booking.customerName || "Razorpay Customer",
      bookingId,
      amount:        amountRupees,
      paymentMethod: "UPI",
      reference:     razorpay_payment_id,
      notes:         `Razorpay order: ${razorpay_order_id}`,
    });

    return res.json({ success: true, payment });
  } catch (err) {
    console.error("Razorpay verify error:", err.message);
    return res.status(err.status || 500).json({ error: err.message });
  }
};

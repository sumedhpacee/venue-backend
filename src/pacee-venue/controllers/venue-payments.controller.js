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

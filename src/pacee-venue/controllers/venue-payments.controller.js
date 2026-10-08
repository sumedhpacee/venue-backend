/**
 * VenueOS — Payments Controller
 * Routes: /api/v1/venue-dashboard/payments
 *
 *   GET    /bookings/:bookingId/payments  → list payments for a booking
 *   POST   /bookings/:bookingId/refund    → request refund (24h rule, paid only)
 */

import { resolveVenueAccess }  from "../services/venue-access.service.js";
import {
  listBookingPayments,
  requestRefund,
} from "../services/venue-payments.service.js";

const resolve = async (req, res) => {
  const access = await resolveVenueAccess(req.staffAccountId, req.userId);
  if (!access) { res.status(404).json({ error: "No venue found for this account." }); return null; }
  return access;
};

export const getBookingPayments = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const payments = await listBookingPayments(req.params.bookingId, access.venueId);
    if (payments === null) return res.status(404).json({ error: "Booking not found" });
    return res.json({ payments });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createRefund = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { amount, reason } = req.body;
    if (!amount) return res.status(400).json({ error: "amount is required" });
    const refund = await requestRefund(req.params.bookingId, access.venueId, amount, reason);
    return res.status(201).json({ refund });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

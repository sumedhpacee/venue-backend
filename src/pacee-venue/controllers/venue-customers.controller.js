/**
 * VenueOS — Customers Controller
 * Routes: /api/v1/venue-dashboard/customers
 *
 *   GET    /              → list customers (PACEE + guest)
 *   POST   /walk-in       → register walk-in (creates guest or links PACEE user)
 *   PUT    /guests/:id    → update guest status (active/blocked/archived)
 *   GET    /:id/history   → booking history for a PACEE customer
 */

import {
  listVenueCustomers,
  registerWalkIn,
  updateGuestStatus,
  getCustomerBookingHistory,
} from "../services/venue-customers.service.js";
import { INDIAN_MOBILE_ERROR } from "../../utils/indianMobile.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listCustomers = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);
    const result = await listVenueCustomers(access.venueId, { limit, offset });
    return res.json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const walkIn = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { name, phone } = req.body;
    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "name is required" });
    }
    if (typeof phone !== "string" || !phone.trim()) {
      return res.status(400).json({ error: INDIAN_MOBILE_ERROR });
    }
    const result = await registerWalkIn(access.venueId, { name: name.trim(), phone });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchGuestStatus = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { status } = req.body;
    if (!status) return res.status(400).json({ error: "status is required" });
    const guest = await updateGuestStatus(req.params.id, access.venueId, status);
    if (!guest) return res.status(404).json({ error: "Guest customer not found" });
    return res.json({ guest });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const customerHistory = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const history = await getCustomerBookingHistory(req.params.id, access.venueId);
    return res.json({ history });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

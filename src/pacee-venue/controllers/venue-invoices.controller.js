/**
 * VenueOS — Invoices Controller
 * Routes: /api/v1/venue-dashboard/invoices
 *
 *   GET    /      → list invoices
 *   GET    /:id   → single invoice with lines
 *   POST   /      → create invoice (XOR user_id / guest_customer_id)
 */

import { resolveVenueAccess } from "../services/venue-access.service.js";
import {
  listInvoices,
  getInvoice,
  createInvoice,
} from "../services/venue-invoices.service.js";

const resolve = async (req, res) => {
  const access = await resolveVenueAccess(req.staffAccountId, req.userId);
  if (!access) { res.status(404).json({ error: "No venue found for this account." }); return null; }
  return access;
};

export const getInvoices = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);
    const invoices = await listInvoices(access.venueId, { limit, offset });
    return res.json({ invoices });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getSingleInvoice = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const invoice = await getInvoice(req.params.id, access.venueId);
    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    return res.json({ invoice });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createNewInvoice = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { userId, guestCustomerId, lines } = req.body;
    const invoice = await createInvoice(access.venueId, { userId, guestCustomerId, lines });
    return res.status(201).json({ invoice });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

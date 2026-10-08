/**
 * VenueOS — Invoices Controller
 * Routes: /api/v1/venue-dashboard/invoices
 *
 *   GET    /      → list invoices
 *   GET    /:id   → single invoice with lines
 *   POST   /      → create invoice (XOR user_id / guest_customer_id)
 */

import {
  listInvoices,
  getInvoice,
  createInvoice,
  updateInvoice,
  voidInvoice,
} from "../services/venue-invoices.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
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

export const patchInvoice = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const invoice = await updateInvoice(req.params.id, access.venueId, req.body || {});
    return res.json({ invoice });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postVoidInvoice = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const invoice = await voidInvoice(req.params.id, access.venueId, access);
    return res.json({ invoice });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

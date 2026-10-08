/**
 * VenueOS — Settlements Controller
 * Routes: /api/v1/venue-dashboard/settlements (mount in pacee-venue/index.js)
 */

import * as svc from "../services/venue-settlements.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const getSettlements = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const limit  = Math.min(parseInt(req.query.limit  ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0,  10), 0);
    const settlements = await svc.listSettlements(access.venueId, { limit, offset });
    return res.json({ settlements });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getSingleSettlement = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const settlement = await svc.getSettlement(req.params.id, access.venueId);
    if (!settlement) return res.status(404).json({ error: "Settlement not found" });
    return res.json({ settlement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createSettlement = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const settlement = await svc.createSettlement(access.venueId, access, req.body || {});
    return res.status(201).json({ settlement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchSettlement = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const settlement = await svc.updateSettlement(req.params.id, access.venueId, req.body || {});
    return res.json({ settlement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postMarkSettlementPaid = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const settlement = await svc.markSettlementPaid(req.params.id, access.venueId, req.body || {});
    return res.json({ settlement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

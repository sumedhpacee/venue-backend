/**
 * VenueOS — Bulk Agreements Controller
 */
import * as svc from "../services/venue-bulk-agreements.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listBulkAgreements = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const agreements = await svc.listBulkAgreements(access.venueId);
    return res.json({ agreements });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getBulkAgreement = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const agreement = await svc.getBulkAgreement(req.params.id, access.venueId);
    if (!agreement) return res.status(404).json({ error: "Agreement not found" });
    return res.json({ agreement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createBulkAgreement = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const agreement = await svc.createBulkAgreement(access.venueId, access, req.body || {});
    return res.status(201).json({ agreement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateBulkAgreement = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const agreement = await svc.updateBulkAgreement(req.params.id, access.venueId, access, req.body || {});
    return res.json({ agreement });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const deleteBulkAgreement = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const result = await svc.deleteBulkAgreement(req.params.id, access.venueId, access);
    return res.json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

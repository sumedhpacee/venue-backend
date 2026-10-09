/**
 * VenueOS — Venue Setup Controller
 * Mount at: /api/v1/venue-dashboard/venue-setup (wire in pacee-venue/index.js separately)
 */

import * as svc from "../services/venue-setup.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const getHours = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const hours = await svc.getHours(access.venueId);
    return res.json({ hours });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const putHours = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const hours = await svc.putHours(access.venueId, access, req.body || {});
    return res.json({ hours });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getSettings = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const settings = await svc.getSettings(access.venueId);
    return res.json({ settings });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchSettings = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const settings = await svc.patchSettings(access.venueId, access, req.body || {});
    return res.json({ settings });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listPolicies = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const policies = await svc.listPolicies(access.venueId);
    return res.json({ policies });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createPolicy = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const policy = await svc.createPolicy(access.venueId, access, req.body || {});
    return res.status(201).json({ policy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchPolicy = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const policy = await svc.patchPolicy(req.params.id, access.venueId, req.body || {});
    return res.json({ policy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listLegalEntities = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const legalEntities = await svc.listLegalEntities(access.venueId);
    return res.json({ legalEntities });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getLegalEntity = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const legalEntity = await svc.getLegalEntity(req.params.id, access.venueId);
    if (!legalEntity) return res.status(404).json({ error: "Legal entity not found" });
    return res.json({ legalEntity });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createLegalEntity = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const legalEntity = await svc.createLegalEntity(access.venueId, access, req.body || {});
    return res.status(201).json({ legalEntity });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchLegalEntity = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const legalEntity = await svc.patchLegalEntity(req.params.id, access.venueId, req.body || {});
    return res.json({ legalEntity });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listBankAccounts = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const bankAccounts = await svc.listBankAccounts(access.venueId);
    return res.json({ bankAccounts });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getBankAccount = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const bankAccount = await svc.getBankAccount(req.params.id, access.venueId);
    if (!bankAccount) return res.status(404).json({ error: "Bank account not found" });
    return res.json({ bankAccount });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createBankAccount = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const bankAccount = await svc.createBankAccount(access.venueId, access, req.body || {});
    return res.status(201).json({ bankAccount });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchBankAccount = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const bankAccount = await svc.patchBankAccount(
      req.params.id,
      access.venueId,
      access,
      req.body || {}
    );
    return res.json({ bankAccount });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const setPrimaryBankAccount = async (req, res) => {
  try {
    const access = resolve(req, res);
    if (!access) return;
    const bankAccount = await svc.setPrimaryBankAccount(
      req.params.id,
      access.venueId,
      access
    );
    return res.json({ bankAccount });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};


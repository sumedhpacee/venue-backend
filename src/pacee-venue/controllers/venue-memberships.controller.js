import * as svc from "../services/venue-memberships.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listPlans = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const includeArchived = req.query.includeArchived === "true";
    const plans = await svc.listPlans(access.venueId, { includeArchived });
    return res.json({ plans });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createPlan = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const plan = await svc.createPlan(access.venueId, access, req.body || {});
    return res.status(201).json({ plan });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updatePlan = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const plan = await svc.updatePlan(req.params.id, access.venueId, req.body || {});
    return res.json({ plan });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archivePlan = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const plan = await svc.archivePlan(req.params.id, access.venueId, access);
    return res.json({ plan });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listMemberships = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const memberships = await svc.listMemberships(access.venueId, {
      status: req.query.status,
      q: req.query.q,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    return res.json({ memberships });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getMembership = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const membership = await svc.getMembership(req.params.id, access.venueId);
    if (!membership) return res.status(404).json({ error: "Membership not found" });
    return res.json({ membership });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const assignMembership = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const membership = await svc.assignMembership(access.venueId, access, req.body || {});
    return res.status(201).json({ membership });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateMembership = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const membership = await svc.updateMembership(req.params.id, access.venueId, req.body || {});
    return res.json({ membership });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const cancelMembership = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const membership = await svc.cancelMembership(req.params.id, access.venueId, access);
    return res.json({ membership });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const renewMembership = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const membership = await svc.renewMembership(
      req.params.id,
      access.venueId,
      access,
      req.body || {}
    );
    return res.status(201).json({ membership });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

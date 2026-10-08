import * as svc from "../services/venue-equipment.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listEquipment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const equipment = await svc.listEquipment(access.venueId, {
      includeArchived: req.query.includeArchived === "true",
      category: req.query.category,
    });
    return res.json({ equipment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getEquipment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const equipment = await svc.getEquipment(req.params.id, access.venueId);
    if (!equipment) return res.status(404).json({ error: "Equipment not found" });
    return res.json({ equipment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createEquipment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const equipment = await svc.createEquipment(access.venueId, access, req.body || {});
    return res.status(201).json({ equipment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateEquipment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const equipment = await svc.updateEquipment(req.params.id, access.venueId, req.body || {});
    return res.json({ equipment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveEquipment = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const equipment = await svc.archiveEquipment(req.params.id, access.venueId, access);
    return res.json({ equipment });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listEquipmentIssues = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const issues = await svc.listEquipmentIssues(req.params.id, access.venueId);
    return res.json({ issues });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createEquipmentIssue = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const issue = await svc.createEquipmentIssue(
      req.params.id,
      access.venueId,
      access,
      req.body || {}
    );
    return res.status(201).json({ issue });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateEquipmentIssue = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const issue = await svc.updateEquipmentIssue(req.params.id, access.venueId, req.body || {});
    return res.json({ issue });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

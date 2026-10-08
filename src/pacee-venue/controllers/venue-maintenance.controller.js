import * as svc from "../services/venue-maintenance.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listMaintenanceTasks = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const tasks = await svc.listMaintenanceTasks(access.venueId, {
      status: req.query.status,
      priority: req.query.priority,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    return res.json({ tasks });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getMaintenanceTask = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const task = await svc.getMaintenanceTask(req.params.id, access.venueId);
    if (!task) return res.status(404).json({ error: "Maintenance task not found" });
    return res.json({ task });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createMaintenanceTask = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const task = await svc.createMaintenanceTask(access.venueId, access, req.body || {});
    return res.status(201).json({ task });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateMaintenanceTask = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const task = await svc.updateMaintenanceTask(req.params.id, access.venueId, req.body || {});
    return res.json({ task });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const completeMaintenanceTask = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const task = await svc.completeMaintenanceTask(req.params.id, access.venueId, access);
    return res.json({ task });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

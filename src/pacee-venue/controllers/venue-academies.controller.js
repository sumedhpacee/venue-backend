import * as svc from "../services/venue-academies.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listAcademies = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const includeArchived = req.query.includeArchived === "true";
    const academies = await svc.listAcademies(access.venueId, { includeArchived });
    return res.json({ academies });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getAcademy = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const academy = await svc.getAcademy(req.params.id, access.venueId);
    if (!academy) return res.status(404).json({ error: "Academy not found" });
    return res.json({ academy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createAcademy = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const academy = await svc.createAcademy(access.venueId, access, req.body || {});
    return res.status(201).json({ academy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateAcademy = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const academy = await svc.updateAcademy(req.params.id, access.venueId, req.body || {});
    return res.json({ academy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveAcademy = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const academy = await svc.archiveAcademy(req.params.id, access.venueId, access);
    return res.json({ academy });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listBatchesForAcademy = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const batches = await svc.listBatchesForAcademy(req.params.id, access.venueId);
    return res.json({ batches });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createBatch = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const batch = await svc.createBatch(req.params.id, access.venueId, access, req.body || {});
    return res.status(201).json({ batch });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateBatch = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const batch = await svc.updateBatch(req.params.id, access.venueId, req.body || {});
    return res.json({ batch });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveBatch = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const batch = await svc.archiveBatch(req.params.id, access.venueId, access);
    return res.json({ batch });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listRoster = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const roster = await svc.listRoster(req.params.id, access.venueId);
    return res.json({ roster });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const addRosterMember = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const member = await svc.addRosterMember(req.params.id, access.venueId, req.body || {});
    return res.status(201).json({ member });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const removeRosterMember = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const member = await svc.removeRosterMember(
      req.params.id,
      req.params.memberId,
      access.venueId
    );
    if (!member) return res.status(404).json({ error: "Roster member not found" });
    return res.json({ member });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

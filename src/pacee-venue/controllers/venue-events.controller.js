import * as svc from "../services/venue-events.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listEvents = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const events = await svc.listEvents(access.venueId, {
      status: req.query.status,
      includeArchived: req.query.includeArchived === "true",
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    return res.json({ events });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getEvent = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const event = await svc.getEvent(req.params.id, access.venueId);
    if (!event) return res.status(404).json({ error: "Event not found" });
    return res.json({ event });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createEvent = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const event = await svc.createEvent(access.venueId, access, req.body || {});
    return res.status(201).json({ event });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateEvent = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const event = await svc.updateEvent(req.params.id, access.venueId, req.body || {});
    return res.json({ event });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveEvent = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const event = await svc.archiveEvent(req.params.id, access.venueId, access);
    return res.json({ event });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listEventRegistrations = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const registrations = await svc.listEventRegistrations(req.params.id, access.venueId);
    return res.json({ registrations });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const registerForEvent = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const registration = await svc.registerForEvent(
      req.params.id,
      access.venueId,
      access,
      req.body || {}
    );
    return res.status(201).json({ registration });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const cancelEventRegistration = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const registration = await svc.cancelEventRegistration(
      req.params.id,
      req.params.registrationId,
      access.venueId,
      access
    );
    return res.json({ registration });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

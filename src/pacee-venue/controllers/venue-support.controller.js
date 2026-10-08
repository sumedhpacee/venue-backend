import * as svc from "../services/venue-support.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listSupportTickets = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const tickets = await svc.listSupportTickets(access.venueId, {
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    return res.json({ tickets });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getSupportTicket = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const ticket = await svc.getSupportTicket(req.params.id, access.venueId);
    if (!ticket) return res.status(404).json({ error: "Support ticket not found" });
    return res.json({ ticket });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createSupportTicket = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const ticket = await svc.createSupportTicket(access.venueId, access, req.body || {});
    return res.status(201).json({ ticket });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateSupportTicket = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const ticket = await svc.updateSupportTicket(req.params.id, access.venueId, req.body || {});
    if (!ticket) return res.status(404).json({ error: "Support ticket not found" });
    return res.json({ ticket });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

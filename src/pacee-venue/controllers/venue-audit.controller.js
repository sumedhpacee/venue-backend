import { getAuditEvent, listAuditEvents } from "../services/venue-audit.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listAuditLogs = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const events = await listAuditEvents({
      organisationId: access.organisationId,
      venueId: access.venueId,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
      action: req.query.action,
      staffAccountId: req.query.staffAccountId,
      targetType: req.query.targetType,
      from: req.query.from,
      to: req.query.to,
    });
    return res.json({ events });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getAuditLog = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const event = await getAuditEvent(
      req.params.id,
      access.organisationId,
      access.venueId,
    );
    if (!event) return res.status(404).json({ error: "Audit event not found" });
    return res.json({ event });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

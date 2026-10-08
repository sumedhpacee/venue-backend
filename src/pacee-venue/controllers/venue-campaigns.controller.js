/**
 * VenueOS — Campaigns Controller
 * Routes: /api/v1/venue-dashboard/campaigns (mount in pacee-venue/index.js)
 */

import * as svc from "../services/venue-campaigns.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listCampaigns = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const limit = Math.min(parseInt(req.query.limit ?? 50, 10), 200);
    const offset = Math.max(parseInt(req.query.offset ?? 0, 10), 0);
    const campaigns = await svc.listCampaigns(access.venueId, {
      status: req.query.status,
      includeArchived: req.query.includeArchived === "true",
      limit,
      offset,
    });
    return res.json({ campaigns });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getCampaign = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const campaign = await svc.getCampaign(req.params.id, access.venueId);
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });
    return res.json({ campaign });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const createCampaign = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const campaign = await svc.createCampaign(access.venueId, access, req.body || {});
    return res.status(201).json({ campaign });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const updateCampaign = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const campaign = await svc.updateCampaign(req.params.id, access.venueId, req.body || {});
    return res.json({ campaign });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveCampaign = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const campaign = await svc.archiveCampaign(req.params.id, access.venueId, access);
    return res.json({ campaign });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

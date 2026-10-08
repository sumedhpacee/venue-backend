/**
 * VenueOS — Ad Wallet Controller
 * Routes: /api/v1/venue-dashboard/ad-wallet (mount in pacee-venue/index.js)
 */

import * as svc from "../services/venue-ad-wallet.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const getAdWallet = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const limit = Math.min(parseInt(req.query.limit ?? 100, 10), 500);
    const offset = Math.max(parseInt(req.query.offset ?? 0, 10), 0);
    const payload = await svc.getAdWallet(access.venueId, { limit, offset });
    return res.json(payload);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postAdWalletEntry = async (req, res) => {
  try {
    const access = resolve(req, res); if (!access) return;
    const entry = await svc.postAdWalletEntry(access.venueId, access, req.body || {});
    return res.status(201).json({ entry });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

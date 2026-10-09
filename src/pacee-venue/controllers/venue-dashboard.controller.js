/**
 * ============================================================
 * PACEE-Venue — Dashboard Controller
 * ============================================================
 *
 * Handles HTTP requests for the venue dashboard overview.
 *
 * Routes handled:
 *   GET  /api/v1/venue-dashboard/overview    → getDashboardOverview
 *   GET  /api/v1/venue-dashboard/venue       → getVenueProfile
 *   PUT  /api/v1/venue-dashboard/venue       → updateVenueProfile
 *
 * All routes are protected (requireAuth) and scoped to the
 * venue owned by the authenticated user.
 * ============================================================
 */

import {
  getDashboardOverview,
  getVenueDetails,
}                            from "../services/venue-dashboard.service.js";
import { venueDb }           from "../../config/db-venue.js";
import { invalidateStaffVenuesCache } from "../services/venue-bootstrap.service.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

// ─────────────────────────────────────────────────────────────
// GET /overview
// ─────────────────────────────────────────────────────────────
/**
 * Returns aggregated stats for the venue dashboard overview cards.
 * Response: { overview: { todayBookings, todayRevenue, weekRevenue, ... } }
 */
export const getOverview = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const overview = await getDashboardOverview(access.venueId);
    return res.json({ overview });
  } catch (err) {
    console.error("Dashboard overview error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch dashboard overview" });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /venue
// ─────────────────────────────────────────────────────────────
/**
 * Returns the full venue profile for the settings / overview page.
 * Response: { venue: { id, name, address, city, sports, ... } }
 */
export const getVenueProfile = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const venue = await getVenueDetails(access.venueId);
    return res.json({ venue });
  } catch (err) {
    console.error("Get venue profile error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch venue profile" });
  }
};

// ─────────────────────────────────────────────────────────────
// PUT /venue
// ─────────────────────────────────────────────────────────────
/**
 * Updates editable venue profile fields.
 * Accepts partial updates — only provided fields are changed.
 *
 * Body fields (all optional):
 *   name, address, city, state, phone, description,
 *   openTime, closeTime, venueType
 *
 * Response: { venue: { ...updatedVenue } }
 */
export const updateVenueProfile = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { name, address, city, state, phone, description, openTime, closeTime, venueType } = req.body;
    const formattedOpenTime  = openTime  && openTime.length  === 5 ? `${openTime}:00`  : openTime  ?? null;
    const formattedCloseTime = closeTime && closeTime.length === 5 ? `${closeTime}:00` : closeTime ?? null;
    await venueDb`
      UPDATE venues
      SET
        name        = COALESCE(${name        ?? null}, name),
        address     = COALESCE(${address     ?? null}, address),
        city        = COALESCE(${city        ?? null}, city),
        state       = COALESCE(${state       ?? null}, state),
        phone       = COALESCE(${phone       ?? null}, phone),
        description = COALESCE(${description ?? null}, description),
        open_time   = COALESCE(${formattedOpenTime  ?? null}::time, open_time),
        close_time  = COALESCE(${formattedCloseTime ?? null}::time, close_time),
        venue_type  = COALESCE(${venueType   ?? null}, venue_type),
        updated_at  = NOW()
      WHERE id = ${access.venueId};
    `;
    invalidateStaffVenuesCache(req.staffAccountId);
    const venue = await getVenueDetails(access.venueId);
    return res.json({ venue });
  } catch (err) {
    console.error("Update venue profile error:", err);
    return res.status(500).json({ error: err.message || "Failed to update venue profile" });
  }
};

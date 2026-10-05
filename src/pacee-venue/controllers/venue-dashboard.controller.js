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

import { venueDb } from "../../config/db-venue.js";
import {
  getDashboardOverview,
  getVenueDetails,
}                            from "../services/venue-dashboard.service.js";

// ─────────────────────────────────────────────────────────────
// Helper: resolveVenueId
// ─────────────────────────────────────────────────────────────
/**
 * Resolves the venue owned by the authenticated user.
 * Returns the venue id or null.
 *
 * @param {string} userId - req.userId (UUID from users table)
 * @returns {Promise<number|null>}
 */
const resolveVenueId = async (userId) => {
  const rows = await venueDb`
    SELECT id FROM venues
    WHERE  owner_id  = ${userId}
      AND  deleted_at IS NULL
    ORDER  BY created_at ASC
    LIMIT  1;
  `;
  return rows[0]?.id ?? null;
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
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const overview = await getDashboardOverview(venueId);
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
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const venue = await getVenueDetails(venueId);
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
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) {
      return res.status(404).json({ error: "No venue found for this account." });
    }

    const {
      name,
      address,
      city,
      state,
      phone,
      description,
      openTime,
      closeTime,
      venueType,
    } = req.body;

    // Build the formatted times (always store as HH:MM:SS)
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
      WHERE id = ${venueId};
    `;

    // Return the refreshed venue object
    const venue = await getVenueDetails(venueId);
    return res.json({ venue });
  } catch (err) {
    console.error("Update venue profile error:", err);
    return res.status(500).json({ error: err.message || "Failed to update venue profile" });
  }
};

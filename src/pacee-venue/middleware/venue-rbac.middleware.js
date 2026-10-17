/**
 * VenueOS RBAC middleware — load context + require permissions.
 */

import { venueDb } from "../../config/db-venue.js";
import { resolveVenueAccess, hasPermission } from "../services/venue-access.service.js";
import { enforceMustChangePassword } from "./venue-must-change-password.middleware.js";

export const requireStaffAccount = (req, res, next) => {
  if (!req.staffAccountId) {
    return res.status(403).json({ error: "VenueOS staff account required" });
  }
  return next();
};

export const loadVenueAccess = async (req, res, next) => {
  try {
    if (!req.staffAccountId) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }
    // Backend gate for temp-password / first-login force change
    return enforceMustChangePassword(req, res, async () => {
      try {
        const requestedVenue = req.headers["x-venue-id"] || req.query.venueId;
        const access = await resolveVenueAccess(req.staffAccountId, req.userId, requestedVenue);
        if (!access) {
          // Verify if staff account was deactivated
          const inactive = await venueDb`
            SELECT 1 FROM staff_assignments
            WHERE staff_account_id = ${req.staffAccountId}
              AND (active = false OR (ends_at IS NOT NULL AND ends_at <= NOW()))
            LIMIT 1;
          `;
          if (inactive[0]) {
            return res.status(403).json({ error: "Staff account access has been deactivated" });
          }
          return res.status(404).json({ error: "No venue found for this account." });
        }
        req.venueAccess = access;
        return next();
      } catch (err) {
        console.error("loadVenueAccess error:", err);
        return res.status(500).json({ error: "Failed to resolve venue access" });
      }
    });
  } catch (err) {
    console.error("loadVenueAccess error:", err);
    return res.status(500).json({ error: "Failed to resolve venue access" });
  }
};

export const requirePermission = (...keys) => (req, res, next) => {
  if (!req.venueAccess) {
    return res.status(500).json({ error: "Venue access not loaded" });
  }
  if (!hasPermission(req.venueAccess, ...keys)) {
    return res.status(403).json({
      error: "Missing permission",
      required: keys,
    });
  }
  return next();
};

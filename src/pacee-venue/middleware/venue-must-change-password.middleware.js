/**
 * Backend gate: block VenueOS dashboard use until must_change_password is cleared.
 * Allowlist: password-changed, accept invite, sync/mine/me, sports.
 */

import { venueDb } from "../../config/db-venue.js";

const ALLOWED_SUFFIXES = [
  "/sync",
  "/setup",
  "/mine",
  "/sports",
  "/invites/accept",
  "/staff/me",
  "/staff/me/password-changed",
];

export const invalidatePasswordChangeCache = (_staffAccountId) => {
  /* status is read from DB on every request */
};

export const enforceMustChangePassword = async (req, res, next) => {
  try {
    if (!req.staffAccountId) return next();

    const path = req.originalUrl?.split("?")[0] || req.path || "";
    if (ALLOWED_SUFFIXES.some((s) => path.endsWith(s))) {
      return next();
    }

    const rows = await venueDb`
      SELECT must_change_password, status
      FROM staff_accounts
      WHERE id = ${req.staffAccountId}
      LIMIT 1;
    `;
    const row = rows[0];
    if (!row) return next();

    if (
      row.status &&
      (String(row.status).toLowerCase() === "suspended" ||
        String(row.status).toLowerCase() === "inactive")
    ) {
      return res.status(403).json({ error: "Staff account is suspended" });
    }

    if (row.must_change_password) {
      return res.status(403).json({
        error: "Password change required",
        code: "MUST_CHANGE_PASSWORD",
      });
    }

    return next();
  } catch (err) {
    console.error("enforceMustChangePassword:", err.message);
    return res.status(500).json({ error: "Failed to verify staff status" });
  }
};

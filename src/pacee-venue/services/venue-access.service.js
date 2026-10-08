/**
 * ============================================================
 * VenueOS — Shared Venue Resolution Helper
 * ============================================================
 *
 * Resolves a venue ID from the authenticated staff context.
 *
 * Priority:
 *   1. Staff assignment (staff_accounts + staff_assignments)
 *      → looks up the venue scope from the active assignment
 *   2. PACEE owner fallback (venues.owner_id)
 *      → supports venue owners who have not yet been migrated
 *         into the organisations/staff_accounts model
 *
 * This module is used by ALL venue-dashboard controllers so
 * the ownership resolution logic lives in one place.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

/**
 * Resolves the venue ID that the caller is authorised to operate.
 *
 * Returns { venueId, staffAccountId, role } or null.
 *
 * @param {string|null} staffAccountId - req.staffAccountId (may be null for PACEE-owner flow)
 * @param {string|null} userId         - req.userId (PACEE UUID, may be null for VenueOS-only staff)
 * @returns {Promise<{ venueId: number, staffAccountId: string|null, role: string|null } | null>}
 */
export const resolveVenueAccess = async (staffAccountId, userId) => {
  // ── Path 1: VenueOS staff_account with an active assignment ──
  if (staffAccountId) {
    const rows = await venueDb`
      SELECT sa.venue_id, r.name AS role
      FROM   staff_assignments sa
      JOIN   roles r ON r.id = sa.role_id
      WHERE  sa.staff_account_id = ${staffAccountId}
        AND  sa.active           = true
        AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
      ORDER  BY sa.created_at DESC
      LIMIT  1;
    `;
    if (rows[0]) {
      return {
        venueId:        rows[0].venue_id,
        staffAccountId,
        role:           rows[0].role,
      };
    }

    // Staff account exists but has no active venue assignment
    // They might be an org-level owner → check staff_assignments with NULL venue_id
    const orgRows = await venueDb`
      SELECT sa.organisation_id, r.name AS role
      FROM   staff_assignments sa
      JOIN   roles r ON r.id = sa.role_id
      WHERE  sa.staff_account_id = ${staffAccountId}
        AND  sa.active           = true
        AND  sa.venue_id IS NULL
        AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
      ORDER  BY sa.created_at DESC
      LIMIT  1;
    `;
    if (orgRows[0]) {
      // Org owner: can operate ALL venues of the org.
      // Return first active venue belonging to the org (by org mapping).
      // For now we resolve by owner_id fallback if userId is present.
      // Full org→venue mapping requires venues.organisation_id (deferred).
      // So we fall through to Path 2.
    }
  }

  // ── Path 2: Legacy PACEE-owner fallback ──────────────────────
  // Supports venue owners who logged in with a PACEE account and
  // whose venue is linked via venues.owner_id.
  if (userId) {
    const rows = await venueDb`
      SELECT id FROM venues
      WHERE  owner_id  = ${userId}
        AND  deleted_at IS NULL
      ORDER  BY created_at ASC
      LIMIT  1;
    `;
    if (rows[0]) {
      return {
        venueId:        rows[0].id,
        staffAccountId: staffAccountId ?? null,
        role:           "owner",
      };
    }
  }

  return null;
};

/**
 * VenueOS — Staff context + venue resolution (standalone RBAC)
 */

import { venueDb } from "../../config/db-venue.js";
import { computeEffectivePermissions } from "./venue-permission-resolve.js";

// High-performance RBAC cache — 5-minute TTL eliminates repeated DB queries
// for the same staff member. Invalidated on role/permission changes.
const ACCESS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes (up from 2)
const accessCache = new Map();

export const invalidateVenueAccessCache = (staffAccountId) => {
  if (!staffAccountId) {
    accessCache.clear();
    return;
  }
  const prefix = `${staffAccountId}:`;
  for (const key of accessCache.keys()) {
    if (key === staffAccountId || String(key).startsWith(prefix)) {
      accessCache.delete(key);
    }
  }
};

/** Invalidate cached access for every staff account with an active assignment on this role. */
export const invalidateAccessCacheForRole = async (roleId) => {
  if (!roleId) return;
  const rows = await venueDb`
    SELECT DISTINCT staff_account_id
    FROM staff_assignments
    WHERE role_id = ${roleId}
      AND active = true
      AND (ends_at IS NULL OR ends_at > NOW());
  `;
  for (const r of rows) {
    invalidateVenueAccessCache(r.staff_account_id);
  }
};

/**
 * @returns {Promise<{
 *   staffAccountId: string,
 *   organisationId: string,
 *   venueId: number,
 *   roleId: string,
 *   role: string,
 *   permissions: string[],
 * } | null>}
 */
export const resolveVenueAccess = async (staffAccountId, _userId = null, requestedVenueId = null) => {
  if (!staffAccountId) return null;

  const cacheKey = `${staffAccountId}:${requestedVenueId || "default"}`;
  const cached = accessCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.access;
  }

  let venueId = null;
  let organisationId = null;
  let roleId = null;
  let role = null;

  if (requestedVenueId) {
    const num = Number(requestedVenueId);
    if (!Number.isNaN(num) && num > 0) {
      const specificAssign = await venueDb`
        SELECT sa.venue_id, sa.organisation_id, sa.role_id, r.name AS role
        FROM   staff_assignments sa
        JOIN   roles r ON r.id = sa.role_id
        WHERE  sa.staff_account_id = ${staffAccountId}
          AND  sa.venue_id          = ${num}
          AND  sa.active            = true
          AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
        LIMIT  1;
      `;
      if (specificAssign[0]) {
        venueId = specificAssign[0].venue_id;
        organisationId = specificAssign[0].organisation_id;
        roleId = specificAssign[0].role_id;
        role = specificAssign[0].role;
      } else {
        const venueRow = await venueDb`
          SELECT v.id
          FROM venues v
          WHERE v.id = ${num} AND v.deleted_at IS NULL
          LIMIT 1;
        `;
        if (venueRow[0]) {
          venueId = venueRow[0].id;
          const anyAssign = await venueDb`
            SELECT sa.organisation_id, sa.role_id, r.name AS role
            FROM   staff_assignments sa
            JOIN   roles r ON r.id = sa.role_id
            WHERE  sa.staff_account_id = ${staffAccountId}
              AND  sa.active           = true
            ORDER  BY sa.created_at DESC
            LIMIT  1;
          `;
          organisationId = anyAssign[0]?.organisation_id || null;
          roleId = anyAssign[0]?.role_id || null;
          role = anyAssign[0]?.role || "owner";
        }
      }
    }
  }

  if (!venueId) {
    const rows = await venueDb`
      SELECT sa.venue_id, sa.organisation_id, sa.role_id, r.name AS role
      FROM   staff_assignments sa
      JOIN   roles r ON r.id = sa.role_id
      WHERE  sa.staff_account_id = ${staffAccountId}
        AND  sa.active           = true
        AND  sa.venue_id IS NOT NULL
        AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
      ORDER  BY sa.created_at DESC
      LIMIT  1;
    `;

    venueId = rows[0]?.venue_id ?? null;
    organisationId = rows[0]?.organisation_id ?? null;
    roleId = rows[0]?.role_id ?? null;
    role = rows[0]?.role ?? null;
  }

  if (venueId == null) {
    const orgRows = await venueDb`
      SELECT sa.organisation_id, sa.role_id, r.name AS role
      FROM   staff_assignments sa
      JOIN   roles r ON r.id = sa.role_id
      WHERE  sa.staff_account_id = ${staffAccountId}
        AND  sa.active           = true
        AND  sa.venue_id IS NULL
        AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
      ORDER  BY sa.created_at DESC
      LIMIT  1;
    `;
    if (!orgRows[0]) return null;

    organisationId = orgRows[0].organisation_id;
    roleId = orgRows[0].role_id;
    role = orgRows[0].role;

    const venueFromOrg = await venueDb`
      SELECT sa.venue_id
      FROM   staff_assignments sa
      WHERE  sa.organisation_id = ${organisationId}
        AND  sa.venue_id IS NOT NULL
        AND  sa.active = true
      ORDER  BY sa.created_at ASC
      LIMIT  1;
    `;
    venueId = venueFromOrg[0]?.venue_id ?? null;
    if (venueId == null) return null;
  }

  const permRows = roleId
    ? await venueDb`
        SELECT p.key
        FROM   role_permissions rp
        JOIN   permissions p ON p.id = rp.permission_id
        WHERE  rp.role_id = ${roleId}
        ORDER  BY p.key;
      `
    : [];

  let roleKeys = permRows.map((r) => r.key);

  if (roleKeys.length === 0 && role && String(role).toLowerCase() === "owner") {
    const all = await venueDb`SELECT key FROM permissions ORDER BY key`;
    roleKeys = all.map((r) => r.key);
  }

  let grants = [];
  let denies = [];
  if (organisationId && venueId != null) {
    try {
      const ovRows = await venueDb`
        SELECT p.key, spo.effect
        FROM staff_permission_overrides spo
        JOIN permissions p ON p.id = spo.permission_id
        WHERE spo.staff_account_id = ${staffAccountId}
          AND spo.organisation_id = ${organisationId}
          AND spo.venue_id = ${venueId};
      `;
      grants = ovRows.filter((r) => r.effect === "grant").map((r) => r.key);
      denies = ovRows.filter((r) => r.effect === "deny").map((r) => r.key);
    } catch (err) {
      // Pre-migration environments: table may not exist yet
      if (err?.code !== "42P01") throw err;
    }
  }

  const permissions = computeEffectivePermissions({
    roleKeys,
    grants,
    denies,
    roleName: role,
  });

  const access = {
    staffAccountId,
    organisationId,
    venueId,
    roleId,
    role,
    permissions,
    rolePermissions: roleKeys,
    permissionGrants: grants,
    permissionDenies: denies,
  };

  accessCache.set(cacheKey, {
    access,
    expiresAt: Date.now() + ACCESS_CACHE_TTL_MS,
  });

  return access;
};

export const hasPermission = (access, ...keys) => {
  if (!access?.permissions?.length) return false;
  return keys.some((k) => access.permissions.includes(k));
};

export const grantAllPermissionsToRole = async (roleId) => {
  await venueDb`
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT ${roleId}, p.id FROM permissions p
    ON CONFLICT DO NOTHING;
  `;
};

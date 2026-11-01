/**
 * VenueOS — Staff context + venue resolution (standalone RBAC)
 */

import { venueDb } from "../../config/db-venue.js";
import { computeEffectivePermissions } from "./venue-permission-resolve.js";
import { normalizeRoleName } from "./venue-role-defaults.js";

// Authorization is read from the database on every protected request.
// Process-local Maps cannot be invalidated across Render instances.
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
export const invalidateAccessCacheForRole = async (roleId, db = venueDb) => {
  if (!roleId) return;
  const rows = await db`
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

const isOwnerRoleName = (name) => {
  const n = normalizeRoleName(name);
  return n === "owner" || n === "organisation owner";
};

const MOCK_OR_EMPTY_VENUE_IDS = new Set([
  "arena-45",
  "apex-sports-pune",
  "urban-play-mumbai",
  "null",
  "undefined",
  "default",
  "primary",
  "[object object]",
]);

/** Parse a requested venue id; returns absent when missing/empty/mock (caller uses default path). */
export const parseRequestedVenueId = (requestedVenueId) => {
  if (requestedVenueId == null) return { kind: "absent" };
  const raw = String(requestedVenueId).trim().toLowerCase();
  if (raw === "" || MOCK_OR_EMPTY_VENUE_IDS.has(raw)) return { kind: "absent" };
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return { kind: "invalid" };
  }
  return { kind: "valid", venueId: num };
};

/**
 * Whether venue belongs to organisation (server-side).
 * Primary: any staff_assignments row linking org + venue.
 * Secondary: venues.organisation_id when the column exists.
 */
export const venueBelongsToOrganisation = async (db, organisationId, venueId) => {
  const viaAssignment = await db`
    SELECT 1
    FROM staff_assignments sa
    WHERE sa.organisation_id = ${organisationId}
      AND sa.venue_id = ${venueId}
    LIMIT 1;
  `;
  if (viaAssignment[0]) return true;

  try {
    const viaVenueCol = await db`
      SELECT 1
      FROM venues v
      WHERE v.id = ${venueId}
        AND v.organisation_id = ${organisationId}
        AND v.deleted_at IS NULL
      LIMIT 1;
    `;
    return Boolean(viaVenueCol[0]);
  } catch (err) {
    // organisation_id may be absent on older venue schemas
    if (err?.code === "42703") return false;
    throw err;
  }
};

const venueIsActive = async (db, venueId) => {
  const rows = await db`
    SELECT v.id
    FROM venues v
    WHERE v.id = ${venueId}
      AND v.deleted_at IS NULL
    LIMIT 1;
  `;
  return Boolean(rows[0]);
};

/**
 * Resolve access for an explicit venue request.
 * @returns {{ venueId, organisationId, roleId, role } | null}
 */
export const resolveExplicitVenueContext = async (db, staffAccountId, venueId) => {
  const specificAssign = await db`
    SELECT sa.venue_id, sa.organisation_id, sa.role_id, r.name AS role
    FROM   staff_assignments sa
    JOIN   roles r ON r.id = sa.role_id
    WHERE  sa.staff_account_id = ${staffAccountId}
      AND  sa.venue_id          = ${venueId}
      AND  sa.active            = true
      AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
    LIMIT  1;
  `;
  if (specificAssign[0]) {
    return {
      venueId: specificAssign[0].venue_id,
      organisationId: specificAssign[0].organisation_id,
      roleId: specificAssign[0].role_id,
      role: specificAssign[0].role,
    };
  }

  // Organisation owner may access any venue verified to belong to their org.
  // Role always comes from the owner assignment — never from another venue's role.
  const ownerAssigns = await db`
    SELECT sa.organisation_id, sa.role_id, r.name AS role
    FROM   staff_assignments sa
    JOIN   roles r ON r.id = sa.role_id
    WHERE  sa.staff_account_id = ${staffAccountId}
      AND  sa.active            = true
      AND  (sa.ends_at IS NULL OR sa.ends_at > NOW())
      AND  (
        lower(r.name) = 'owner'
        OR lower(r.name) = 'organisation owner'
      )
    ORDER BY sa.created_at DESC;
  `;

  if (!ownerAssigns.length) return null;

  const activeVenue = await venueIsActive(db, venueId);
  if (!activeVenue) return null;

  for (const owner of ownerAssigns) {
    const inOrg = await venueBelongsToOrganisation(db, owner.organisation_id, venueId);
    if (inOrg) {
      return {
        venueId,
        organisationId: owner.organisation_id,
        roleId: owner.role_id,
        role: owner.role,
      };
    }
  }

  return null;
};

const buildAccessWithPermissions = async (
  db,
  { staffAccountId, organisationId, venueId, roleId, role },
) => {
  const permRows = roleId
    ? await db`
        SELECT p.key
        FROM   role_permissions rp
        JOIN   permissions p ON p.id = rp.permission_id
        WHERE  rp.role_id = ${roleId}
        ORDER  BY p.key;
      `
    : [];

  let roleKeys = permRows.map((r) => r.key);

  if (roleKeys.length === 0 && role && isOwnerRoleName(role)) {
    const all = await db`SELECT key FROM permissions ORDER BY key`;
    roleKeys = all.map((r) => r.key);
  }

  let grants = [];
  let denies = [];
  if (organisationId && venueId != null) {
    try {
      const ovRows = await db`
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

  return {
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
};

/**
 * @param {string} staffAccountId
 * @param {string|null} [_userId]
 * @param {string|number|null} [requestedVenueId]
 * @param {{ db?: typeof venueDb }} [options] — inject `db` for tests only
 * @returns {Promise<{
 *   staffAccountId: string,
 *   organisationId: string,
 *   venueId: number,
 *   roleId: string,
 *   role: string,
 *   permissions: string[],
 * } | null>}
 */
export const resolveVenueAccess = async (
  staffAccountId,
  _userId = null,
  requestedVenueId = null,
  { db = venueDb } = {},
) => {
  if (!staffAccountId) return null;

  const parsed = parseRequestedVenueId(requestedVenueId);

  // Explicit but malformed header/query — deny (do not silently use default venue).
  if (parsed.kind === "invalid") {
    return null;
  }

  let venueId;
  let organisationId;
  let roleId;
  let role;

  if (parsed.kind === "valid") {
    const explicit = await resolveExplicitVenueContext(db, staffAccountId, parsed.venueId);
    // Explicit request: never fall through to an unrelated default venue.
    if (!explicit) return null;
    venueId = explicit.venueId;
    organisationId = explicit.organisationId;
    roleId = explicit.roleId;
    role = explicit.role;
  } else {
    const rows = await db`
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

    if (venueId == null) {
      const orgRows = await db`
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

      const venueFromOrg = await db`
        SELECT sa.venue_id
        FROM   staff_assignments sa
        WHERE  sa.organisation_id = ${organisationId}
          AND  sa.venue_id IS NOT NULL
          AND  sa.active = true
        ORDER  BY sa.created_at ASC
        LIMIT  1;
      `;
      venueId = venueFromOrg[0]?.venue_id ?? null;
      if (venueId == null) {
        try {
          const directVenue = await db`
            SELECT id
            FROM venues
            WHERE organisation_id = ${organisationId}
              AND deleted_at IS NULL
            ORDER BY created_at ASC
            LIMIT 1;
          `;
          if (directVenue[0]?.id) {
            venueId = directVenue[0].id;
          }
        } catch {
          /* organisation_id column may not exist on older schemas */
        }
      }
      if (venueId == null) return null;
    }
  }

  const access = await buildAccessWithPermissions(db, {
    staffAccountId,
    organisationId,
    venueId,
    roleId,
    role,
  });

  return access;
};

export const hasPermission = (access, ...keys) => {
  if (!access?.permissions?.length) return false;
  return keys.some((k) => access.permissions.includes(k));
};

export const grantAllPermissionsToRole = async (roleId, db = venueDb) => {
  await db`
    INSERT INTO role_permissions (role_id, permission_id)
    SELECT ${roleId}, p.id FROM permissions p
    ON CONFLICT DO NOTHING;
  `;
};

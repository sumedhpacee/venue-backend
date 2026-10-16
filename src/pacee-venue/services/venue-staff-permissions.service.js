/**
 * Individual staff permission overrides (grant/deny) — not role_permissions.
 */

import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";
import { invalidateVenueAccessCache, hasPermission } from "./venue-access.service.js";
import {
  assertOverrideWritePolicy,
  computeEffectivePermissions,
  sortedUnique,
} from "./venue-permission-resolve.js";

const loadTargetAssignment = async (staffAccountId, organisationId, venueId) => {
  const rows = await venueDb`
    SELECT sa.id, sa.role_id, r.name AS role_name
    FROM staff_assignments sa
    JOIN roles r ON r.id = sa.role_id
    WHERE sa.staff_account_id = ${staffAccountId}
      AND sa.organisation_id = ${organisationId}
      AND sa.venue_id = ${venueId}
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
    LIMIT 1;
  `;
  return rows[0] || null;
};

const loadRoleKeys = async (roleId) => {
  if (!roleId) return [];
  const rows = await venueDb`
    SELECT p.key
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ${roleId}
    ORDER BY p.key;
  `;
  return rows.map((r) => r.key);
};

const loadOverrides = async (staffAccountId, organisationId, venueId) => {
  const rows = await venueDb`
    SELECT p.key, spo.effect
    FROM staff_permission_overrides spo
    JOIN permissions p ON p.id = spo.permission_id
    WHERE spo.staff_account_id = ${staffAccountId}
      AND spo.organisation_id = ${organisationId}
      AND spo.venue_id = ${venueId};
  `;
  return {
    grants: rows.filter((r) => r.effect === "grant").map((r) => r.key).sort(),
    denies: rows.filter((r) => r.effect === "deny").map((r) => r.key).sort(),
  };
};

const resolvePermissionIds = async (keys) => {
  const unique = sortedUnique(keys);
  const map = new Map();
  for (const key of unique) {
    const rows = await venueDb`SELECT id FROM permissions WHERE key = ${key} LIMIT 1`;
    if (!rows[0]) {
      throw Object.assign(new Error(`Unknown permission: ${key}`), { status: 400 });
    }
    map.set(key, rows[0].id);
  }
  return map;
};

/** Clear all overrides for staff at org+venue (role change / reset). */
export const clearStaffPermissionOverrides = async (
  staffAccountId,
  organisationId,
  venueId,
) => {
  await venueDb`
    DELETE FROM staff_permission_overrides
    WHERE staff_account_id = ${staffAccountId}
      AND organisation_id = ${organisationId}
      AND venue_id = ${venueId};
  `;
  invalidateVenueAccessCache(staffAccountId);
};

export const getStaffPermissions = async (staffAccountId, access) => {
  const assignment = await loadTargetAssignment(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );
  if (!assignment) {
    throw Object.assign(new Error("Staff member not found in this organisation venue"), {
      status: 404,
    });
  }

  const rolePermissions = await loadRoleKeys(assignment.role_id);
  const { grants, denies } = await loadOverrides(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );
  const effective = computeEffectivePermissions({
    roleKeys: rolePermissions,
    grants,
    denies,
    roleName: assignment.role_name,
  });

  return {
    staffAccountId,
    roleId: assignment.role_id,
    roleName: assignment.role_name,
    organisationId: access.organisationId,
    venueId: access.venueId,
    rolePermissions,
    grants,
    denies,
    effective,
    affectsOnlyThisStaffMember: true,
  };
};

export const replaceStaffPermissions = async (
  staffAccountId,
  access,
  { grants = [], denies = [] } = {},
) => {
  const assignment = await loadTargetAssignment(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );
  const rolePermissions = assignment
    ? await loadRoleKeys(assignment.role_id)
    : [];

  const before = assignment
    ? await loadOverrides(staffAccountId, access.organisationId, access.venueId)
    : { grants: [], denies: [] };

  const policy = assertOverrideWritePolicy({
    actorStaffAccountId: access.staffAccountId,
    targetStaffAccountId: staffAccountId,
    actorPermissions: access.permissions || [],
    actorHasRolesManage: hasPermission(access, "roles.manage"),
    actorHasStaffInvite: hasPermission(access, "staff.invite"),
    targetRoleName: assignment?.role_name,
    targetRolePermissions: rolePermissions,
    grants,
    denies,
    targetInScope: Boolean(assignment),
  });

  // Validate catalog keys before any write
  const idMap = await resolvePermissionIds([...policy.grants, ...policy.denies]);

  // Replace-all in scope (delete then insert) — only after policy + catalog OK
  await venueDb`
    DELETE FROM staff_permission_overrides
    WHERE staff_account_id = ${staffAccountId}
      AND organisation_id = ${access.organisationId}
      AND venue_id = ${access.venueId};
  `;

  for (const key of policy.grants) {
    await venueDb`
      INSERT INTO staff_permission_overrides (
        staff_account_id, organisation_id, venue_id, permission_id, effect,
        created_by_staff_account_id, updated_by_staff_account_id, created_at, updated_at
      )
      VALUES (
        ${staffAccountId}, ${access.organisationId}, ${access.venueId},
        ${idMap.get(key)}, 'grant',
        ${access.staffAccountId}, ${access.staffAccountId}, NOW(), NOW()
      );
    `;
  }
  for (const key of policy.denies) {
    await venueDb`
      INSERT INTO staff_permission_overrides (
        staff_account_id, organisation_id, venue_id, permission_id, effect,
        created_by_staff_account_id, updated_by_staff_account_id, created_at, updated_at
      )
      VALUES (
        ${staffAccountId}, ${access.organisationId}, ${access.venueId},
        ${idMap.get(key)}, 'deny',
        ${access.staffAccountId}, ${access.staffAccountId}, NOW(), NOW()
      );
    `;
  }

  invalidateVenueAccessCache(staffAccountId);

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId: access.venueId,
    action: "staff.permissions_updated",
    targetType: "staff_accounts",
    targetId: staffAccountId,
    metadata: {
      before,
      after: { grants: policy.grants, denies: policy.denies },
      mode: policy.mode,
    },
  });

  return getStaffPermissions(staffAccountId, access);
};

export const resetStaffPermissions = async (staffAccountId, access) => {
  const assignment = await loadTargetAssignment(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );
  if (!assignment) {
    throw Object.assign(new Error("Staff member not found in this organisation venue"), {
      status: 404,
    });
  }

  // Same authority gate as replace with empty sets (manager OK; owner OK; self blocked)
  assertOverrideWritePolicy({
    actorStaffAccountId: access.staffAccountId,
    targetStaffAccountId: staffAccountId,
    actorPermissions: access.permissions || [],
    actorHasRolesManage: hasPermission(access, "roles.manage"),
    actorHasStaffInvite: hasPermission(access, "staff.invite"),
    targetRoleName: assignment.role_name,
    targetRolePermissions: await loadRoleKeys(assignment.role_id),
    grants: [],
    denies: [],
    targetInScope: true,
  });

  const before = await loadOverrides(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );

  await clearStaffPermissionOverrides(
    staffAccountId,
    access.organisationId,
    access.venueId,
  );

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId: access.venueId,
    action: "staff.permissions_reset",
    targetType: "staff_accounts",
    targetId: staffAccountId,
    metadata: { before },
  });

  return getStaffPermissions(staffAccountId, access);
};

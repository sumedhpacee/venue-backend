import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";
import { invalidateAccessCacheForRole } from "./venue-access.service.js";
import { assertCustomRoleCreateAllowed } from "./venue-rbac-guards.js";
import {
  defaultKeysForRole,
  diffAgainstDefaults,
  assertOwnerEssentials,
  setsEqual,
  normalizeRoleName,
  displayNameForRole,
} from "./venue-role-defaults.js";

const listAllCatalogKeys = async () => {
  const rows = await venueDb`SELECT key FROM permissions ORDER BY key`;
  return rows.map((r) => r.key);
};

export const listPermissionsCatalog = async () => {
  const rows = await venueDb`SELECT id, key, description FROM permissions ORDER BY key`;
  return rows.map((r) => ({ id: r.id, key: r.key, description: r.description }));
};

const countAffectedStaff = async (roleId, organisationId) => {
  const rows = await venueDb`
    SELECT COUNT(*)::int AS n
    FROM staff_assignments
    WHERE role_id = ${roleId}
      AND organisation_id = ${organisationId}
      AND active = true
      AND (ends_at IS NULL OR ends_at > NOW());
  `;
  return rows[0]?.n ?? 0;
};

const getRolePermissionKeys = async (roleId) => {
  const perms = await venueDb`
    SELECT p.key
    FROM role_permissions rp
    JOIN permissions p ON p.id = rp.permission_id
    WHERE rp.role_id = ${roleId}
    ORDER BY p.key;
  `;
  return perms.map((p) => p.key);
};

const mapRoleRow = async (r, organisationId, allCatalogKeys) => {
  const permissions = await getRolePermissionKeys(r.id);
  const defaultPermissions = defaultKeysForRole(r.name, allCatalogKeys);
  const permissionsCustomized = Boolean(r.permissions_customized);
  const isCustomized =
    permissionsCustomized || !setsEqual(permissions, defaultPermissions);
  const affectedStaffCount = await countAffectedStaff(r.id, organisationId);
  const restorePreview = diffAgainstDefaults(r.name, permissions, allCatalogKeys);

  return {
    id: r.id,
    name: r.name,
    displayName: displayNameForRole(r.name),
    description: r.description,
    systemRole: r.system_role,
    permissions,
    defaultPermissions,
    permissionsCustomized,
    isCustomized,
    affectedStaffCount,
    restorePreview,
    createdAt: r.created_at,
  };
};

export const listRoles = async (organisationId) => {
  const allCatalogKeys = await listAllCatalogKeys();
  const roles = await venueDb`
    SELECT id, name, description, system_role, permissions_customized, created_at
    FROM roles
    WHERE organisation_id = ${organisationId}
    ORDER BY
      CASE lower(name)
        WHEN 'owner' THEN 0
        WHEN 'manager' THEN 1
        WHEN 'finance' THEN 2
        WHEN 'staff' THEN 3
        ELSE 4
      END,
      name;
  `;

  const result = [];
  for (const r of roles) {
    result.push(await mapRoleRow(r, organisationId, allCatalogKeys));
  }
  return result;
};

export const getRole = async (roleId, organisationId) => {
  const allCatalogKeys = await listAllCatalogKeys();
  const rows = await venueDb`
    SELECT id, name, description, system_role, permissions_customized, created_at
    FROM roles
    WHERE id = ${roleId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  if (!rows[0]) return null;
  return mapRoleRow(rows[0], organisationId, allCatalogKeys);
};

export const getRestorePreview = async (roleId, organisationId) => {
  const role = await getRole(roleId, organisationId);
  if (!role) return null;
  return {
    roleId: role.id,
    name: role.name,
    displayName: role.displayName,
    affectedStaffCount: role.affectedStaffCount,
    willAdd: role.restorePreview.willAdd,
    willRemove: role.restorePreview.willRemove,
    defaultPermissions: role.defaultPermissions,
    currentPermissions: role.permissions,
  };
};

export const createRole = async (organisationId, access, { name, description, permissionKeys = [] }) => {
  assertCustomRoleCreateAllowed();
  if (!name?.trim()) {
    throw Object.assign(new Error("Role name is required"), { status: 400 });
  }

  const actorRoleNorm = normalizeRoleName(access.role || "");
  if (actorRoleNorm !== "owner") {
    if (normalizeRoleName(name) === "owner") {
      throw Object.assign(new Error("Only an Organisation Owner can create an Owner role"), {
        status: 403,
      });
    }
    const actorPerms = access.permissions || [];
    const beyondScope = (permissionKeys || []).filter((k) => !actorPerms.includes(k));
    if (beyondScope.length > 0) {
      throw Object.assign(
        new Error(`Cannot grant permissions beyond the scope you are authorized to administer: ${beyondScope.join(", ")}`),
        { status: 403 },
      );
    }
  }

  const rows = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, permissions_customized, created_at, updated_at)
    VALUES (${organisationId}, ${name.trim()}, ${description ?? null}, false, true, NOW(), NOW())
    RETURNING id;
  `;
  const roleId = rows[0].id;
  await replaceRolePermissions(roleId, permissionKeys, { roleName: name.trim() });

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "role.created",
    targetType: "roles",
    targetId: roleId,
    metadata: { name, permissionKeys },
  });

  await invalidateAccessCacheForRole(roleId);
  return getRole(roleId, organisationId);
};

export const updateRole = async (roleId, organisationId, access, { name, description, permissionKeys }) => {
  const existing = await venueDb`
    SELECT id, name, permissions_customized
    FROM roles
    WHERE id = ${roleId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  const actorRoleNorm = normalizeRoleName(access.role || "");
  const targetRoleNorm = normalizeRoleName(existing[0].name || "");

  if (targetRoleNorm === "owner" && actorRoleNorm !== "owner") {
    throw Object.assign(new Error("Only an Organisation Owner can modify the Owner role"), {
      status: 403,
    });
  }

  if (targetRoleNorm === "owner" && name && normalizeRoleName(name) !== "owner") {
    throw Object.assign(new Error("Cannot rename the owner role"), { status: 400 });
  }

  if (actorRoleNorm !== "owner" && Array.isArray(permissionKeys)) {
    const actorPerms = access.permissions || [];
    const beyondScope = permissionKeys.filter((k) => !actorPerms.includes(k));
    if (beyondScope.length > 0) {
      throw Object.assign(
        new Error(`Cannot grant permissions beyond the scope you are authorized to administer: ${beyondScope.join(", ")}`),
        { status: 403 },
      );
    }
  }

  const beforeKeys = Array.isArray(permissionKeys)
    ? await getRolePermissionKeys(roleId)
    : null;

  if (Array.isArray(permissionKeys)) {
    const unique = [...new Set(permissionKeys.map(String))];
    assertOwnerEssentials(existing[0].name, unique);

    const catalogRows = await venueDb`SELECT id, key FROM permissions`;
    const catalogMap = new Map(catalogRows.map((r) => [r.key, r.id]));
    for (const key of unique) {
      if (!catalogMap.has(key)) {
        throw Object.assign(new Error(`Unknown permission: ${key}`), { status: 400 });
      }
    }

    await venueDb.transaction((tx) => {
      const queries = [
        tx`
          UPDATE roles
          SET
            name = COALESCE(${name ?? null}, name),
            description = COALESCE(${description ?? null}, description),
            permissions_customized = true,
            updated_at = NOW()
          WHERE id = ${roleId} AND organisation_id = ${organisationId};
        `,
        tx`DELETE FROM role_permissions WHERE role_id = ${roleId}`,
      ];
      for (const key of unique) {
        const permissionId = catalogMap.get(key);
        queries.push(
          tx`
            INSERT INTO role_permissions (role_id, permission_id)
            VALUES (${roleId}, ${permissionId})
            ON CONFLICT DO NOTHING;
          `,
        );
      }
      return queries;
    });
  } else {
    await venueDb`
      UPDATE roles
      SET
        name = COALESCE(${name ?? null}, name),
        description = COALESCE(${description ?? null}, description),
        updated_at = NOW()
      WHERE id = ${roleId} AND organisation_id = ${organisationId};
    `;
  }

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "role.updated",
    targetType: "roles",
    targetId: roleId,
    metadata: {
      name,
      permissionKeys,
      previousPermissionKeys: beforeKeys,
    },
  });

  await invalidateAccessCacheForRole(roleId);
  return getRole(roleId, organisationId);
};

/**
 * Explicit restore — only path that resets customized roles to code defaults.
 */
export const restoreRoleDefaults = async (roleId, organisationId, access) => {
  const existing = await venueDb`
    SELECT id, name
    FROM roles
    WHERE id = ${roleId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  if (!existing[0]) return null;

  const actorRoleNorm = normalizeRoleName(access.role || "");
  const targetRoleNorm = normalizeRoleName(existing[0].name || "");
  if (targetRoleNorm === "owner" && actorRoleNorm !== "owner") {
    throw Object.assign(new Error("Only an Organisation Owner can restore the Owner role"), {
      status: 403,
    });
  }

  const allCatalogKeys = await listAllCatalogKeys();
  const beforeKeys = await getRolePermissionKeys(roleId);
  const defaults = defaultKeysForRole(existing[0].name, allCatalogKeys);
  const preview = diffAgainstDefaults(existing[0].name, beforeKeys, allCatalogKeys);

  const catalogRows = await venueDb`SELECT id, key FROM permissions`;
  const catalogMap = new Map(catalogRows.map((r) => [r.key, r.id]));

  await venueDb.transaction((tx) => {
    const queries = [
      tx`DELETE FROM role_permissions WHERE role_id = ${roleId}`,
    ];
    for (const key of defaults) {
      const permissionId = catalogMap.get(key);
      if (permissionId) {
        queries.push(
          tx`
            INSERT INTO role_permissions (role_id, permission_id)
            VALUES (${roleId}, ${permissionId})
            ON CONFLICT DO NOTHING;
          `,
        );
      }
    }
    queries.push(
      tx`
        UPDATE roles
        SET permissions_customized = false, updated_at = NOW()
        WHERE id = ${roleId} AND organisation_id = ${organisationId};
      `,
    );
    return queries;
  });

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "role.permissions_restored",
    targetType: "roles",
    targetId: roleId,
    metadata: {
      previousPermissionKeys: beforeKeys,
      defaultPermissions: defaults,
      willAdd: preview.willAdd,
      willRemove: preview.willRemove,
    },
  });

  await invalidateAccessCacheForRole(roleId);
  return getRole(roleId, organisationId);
};

const replaceRolePermissions = async (roleId, permissionKeys, { roleName } = {}) => {
  const unique = [...new Set((permissionKeys || []).map(String))];
  if (roleName) {
    assertOwnerEssentials(roleName, unique);
  }

  const catalogRows = await venueDb`SELECT id, key FROM permissions`;
  const catalogMap = new Map(catalogRows.map((r) => [r.key, r.id]));

  for (const key of unique) {
    if (!catalogMap.has(key)) {
      throw Object.assign(new Error(`Unknown permission: ${key}`), { status: 400 });
    }
  }

  await venueDb.transaction((tx) => {
    const queries = [
      tx`DELETE FROM role_permissions WHERE role_id = ${roleId}`,
    ];
    for (const key of unique) {
      const permissionId = catalogMap.get(key);
      queries.push(
        tx`
          INSERT INTO role_permissions (role_id, permission_id)
          VALUES (${roleId}, ${permissionId})
          ON CONFLICT DO NOTHING;
        `,
      );
    }
    return queries;
  });
};

/** Apply default keys for a role id (bootstrap helper). */
export const applyDefaultPermissionsToRole = async (roleId, roleName) => {
  const allCatalogKeys = await listAllCatalogKeys();
  const keys = defaultKeysForRole(roleName, allCatalogKeys);
  await replaceRolePermissions(roleId, keys, { roleName });
};

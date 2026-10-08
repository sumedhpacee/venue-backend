import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

export const listPermissionsCatalog = async () => {
  const rows = await venueDb`SELECT id, key, description FROM permissions ORDER BY key`;
  return rows.map((r) => ({ id: r.id, key: r.key, description: r.description }));
};

export const listRoles = async (organisationId) => {
  const roles = await venueDb`
    SELECT id, name, description, system_role, created_at
    FROM roles
    WHERE organisation_id = ${organisationId}
    ORDER BY name;
  `;

  const result = [];
  for (const r of roles) {
    const perms = await venueDb`
      SELECT p.key
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = ${r.id}
      ORDER BY p.key;
    `;
    result.push({
      id: r.id,
      name: r.name,
      description: r.description,
      systemRole: r.system_role,
      permissions: perms.map((p) => p.key),
      createdAt: r.created_at,
    });
  }
  return result;
};

export const createRole = async (organisationId, access, { name, description, permissionKeys = [] }) => {
  if (!name?.trim()) {
    throw Object.assign(new Error("Role name is required"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
    VALUES (${organisationId}, ${name.trim()}, ${description ?? null}, false, NOW(), NOW())
    RETURNING id;
  `;
  const roleId = rows[0].id;
  await replaceRolePermissions(roleId, permissionKeys);

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "role.created",
    targetType: "roles",
    targetId: roleId,
    metadata: { name, permissionKeys },
  });

  const all = await listRoles(organisationId);
  return all.find((r) => r.id === roleId);
};

export const updateRole = async (roleId, organisationId, access, { name, description, permissionKeys }) => {
  const existing = await venueDb`
    SELECT id, name FROM roles
    WHERE id = ${roleId} AND organisation_id = ${organisationId}
    LIMIT 1;
  `;
  if (!existing[0]) return null;

  // Prevent non-owners from changing their own role grants via this API —
  // roles.manage is already required; also block renaming system owner role away.
  if (String(existing[0].name).toLowerCase() === "owner" && name && name.toLowerCase() !== "owner") {
    throw Object.assign(new Error("Cannot rename the owner role"), { status: 400 });
  }

  await venueDb`
    UPDATE roles
    SET
      name = COALESCE(${name ?? null}, name),
      description = COALESCE(${description ?? null}, description),
      updated_at = NOW()
    WHERE id = ${roleId} AND organisation_id = ${organisationId};
  `;

  if (Array.isArray(permissionKeys)) {
    await replaceRolePermissions(roleId, permissionKeys);
  }

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "role.updated",
    targetType: "roles",
    targetId: roleId,
    metadata: { name, permissionKeys },
  });

  const all = await listRoles(organisationId);
  return all.find((r) => r.id === roleId);
};

const replaceRolePermissions = async (roleId, permissionKeys) => {
  await venueDb`DELETE FROM role_permissions WHERE role_id = ${roleId}`;
  for (const key of permissionKeys) {
    const p = await venueDb`SELECT id FROM permissions WHERE key = ${key} LIMIT 1`;
    if (!p[0]) {
      throw Object.assign(new Error(`Unknown permission: ${key}`), { status: 400 });
    }
    await venueDb`
      INSERT INTO role_permissions (role_id, permission_id)
      VALUES (${roleId}, ${p[0].id})
      ON CONFLICT DO NOTHING;
    `;
  }
};

import {
  listRoles,
  createRole,
  updateRole,
  listPermissionsCatalog,
  getRestorePreview,
  restoreRoleDefaults,
} from "../services/venue-roles.service.js";
import { hasPermission } from "../services/venue-access.service.js";

export const getRoles = async (req, res) => {
  try {
    const canManageRoles = hasPermission(req.venueAccess, "roles.manage");
    const canReadRoles = canManageRoles || hasPermission(req.venueAccess, "staff.read");

    const roles = canReadRoles
      ? await listRoles(req.venueAccess.organisationId)
      : [];

    return res.json({
      roles,
      canManageRoles,
      role: req.venueAccess.role,
      roleId: req.venueAccess.roleId,
      myPermissions: req.venueAccess.permissions || [],
    });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getPermissionCatalog = async (req, res) => {
  try {
    const permissions = await listPermissionsCatalog();
    return res.json({ permissions });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getRoleRestorePreview = async (req, res) => {
  try {
    const preview = await getRestorePreview(
      req.params.id,
      req.venueAccess.organisationId,
    );
    if (!preview) return res.status(404).json({ error: "Role not found" });
    return res.json({ preview });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postRole = async (req, res) => {
  try {
    const { name, description, permissions } = req.body || {};
    const role = await createRole(req.venueAccess.organisationId, req.venueAccess, {
      name,
      description,
      permissionKeys: permissions || [],
    });
    return res.status(201).json({ role });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchRole = async (req, res) => {
  try {
    const { name, description, permissions } = req.body || {};
    const role = await updateRole(
      req.params.id,
      req.venueAccess.organisationId,
      req.venueAccess,
      { name, description, permissionKeys: permissions },
    );
    if (!role) return res.status(404).json({ error: "Role not found" });
    return res.json({ role });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postRestoreRoleDefaults = async (req, res) => {
  try {
    const role = await restoreRoleDefaults(
      req.params.id,
      req.venueAccess.organisationId,
      req.venueAccess,
    );
    if (!role) return res.status(404).json({ error: "Role not found" });
    return res.json({ role, message: "Role permissions restored to defaults" });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

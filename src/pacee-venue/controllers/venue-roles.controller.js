import {
  listRoles,
  createRole,
  updateRole,
  listPermissionsCatalog,
} from "../services/venue-roles.service.js";

export const getRoles = async (req, res) => {
  try {
    const roles = await listRoles(req.venueAccess.organisationId);
    return res.json({ roles });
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
      { name, description, permissionKeys: permissions }
    );
    if (!role) return res.status(404).json({ error: "Role not found" });
    return res.json({ role });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

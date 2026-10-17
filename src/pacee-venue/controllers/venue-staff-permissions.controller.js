import {
  getStaffPermissions,
  replaceStaffPermissions,
  resetStaffPermissions,
} from "../services/venue-staff-permissions.service.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const requireStaffUuid = (req, res) => {
  const id = req.params.staffAccountId;
  if (!id || !UUID_RE.test(id)) {
    res.status(400).json({ error: "Invalid staff account id" });
    return null;
  }
  return id;
};

export const getStaffMemberPermissions = async (req, res) => {
  try {
    const id = requireStaffUuid(req, res);
    if (!id) return;
    const result = await getStaffPermissions(id, req.venueAccess);
    return res.json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const putStaffMemberPermissions = async (req, res) => {
  try {
    const id = requireStaffUuid(req, res);
    if (!id) return;
    const { grants, denies } = req.body || {};
    const result = await replaceStaffPermissions(id, req.venueAccess, {
      grants: Array.isArray(grants) ? grants : [],
      denies: Array.isArray(denies) ? denies : [],
    });
    return res.json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postResetStaffMemberPermissions = async (req, res) => {
  try {
    const id = requireStaffUuid(req, res);
    if (!id) return;
    const result = await resetStaffPermissions(id, req.venueAccess);
    return res.json({ ...result, message: "Individual overrides cleared for this staff member" });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

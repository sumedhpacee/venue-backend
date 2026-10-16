import {
  listInvites,
  createInvite,
  revokeInvite,
  acceptInvite,
  resendInvite,
  clearMustChangePassword,
  getStaffMe,
  listRbacStaffDirectory,
} from "../services/venue-invites.service.js";

export const getInvites = async (req, res) => {
  try {
    const invites = await listInvites(req.venueAccess.organisationId);
    return res.json({ invites });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postInvite = async (req, res) => {
  try {
    const result = await createInvite(
      req.venueAccess.organisationId,
      req.venueAccess,
      req.body || {},
    );
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postRevokeInvite = async (req, res) => {
  try {
    const ok = await revokeInvite(
      req.params.id,
      req.venueAccess.organisationId,
      req.venueAccess,
    );
    if (!ok) return res.status(404).json({ error: "Invite not found" });
    return res.json({ message: "Invite revoked" });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postResendInvite = async (req, res) => {
  try {
    const result = await resendInvite(
      req.params.id,
      req.venueAccess.organisationId,
      req.venueAccess,
    );
    return res.json(result);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postAcceptInvite = async (req, res) => {
  try {
    const inviteId = req.body?.inviteId || req.params.id;
    if (!inviteId) return res.status(400).json({ error: "inviteId is required" });

    const result = await acceptInvite({
      inviteId,
      firebaseUid: req.firebaseUid,
      firebaseEmail: req.firebaseEmail,
      displayName: req.body?.displayName,
    });
    return res.json({ message: "Invite accepted", ...result });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getMe = async (req, res) => {
  try {
    if (!req.staffAccountId) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }
    const me = await getStaffMe(req.staffAccountId, req.firebaseEmail);
    return res.json({ me });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postPasswordChanged = async (req, res) => {
  try {
    if (!req.staffAccountId) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }
    const result = await clearMustChangePassword(req.staffAccountId);
    return res.json({ message: "Password change acknowledged", ...result });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const getRbacDirectory = async (req, res) => {
  try {
    const staff = await listRbacStaffDirectory(
      req.venueAccess.organisationId,
      req.venueAccess.venueId,
    );
    return res.json({ staff });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

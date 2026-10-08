import {
  listInvites,
  createInvite,
  revokeInvite,
  acceptInvite,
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
    const invite = await createInvite(
      req.venueAccess.organisationId,
      req.venueAccess,
      req.body || {}
    );
    return res.status(201).json({ invite });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const postRevokeInvite = async (req, res) => {
  try {
    const ok = await revokeInvite(
      req.params.id,
      req.venueAccess.organisationId,
      req.venueAccess
    );
    if (!ok) return res.status(404).json({ error: "Invite not found or not pending" });
    return res.json({ message: "Invite revoked" });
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

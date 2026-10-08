import {
  getOrganisation,
  updateOrganisation,
  archiveOrganisation,
} from "../services/venue-org.service.js";

export const getOrg = async (req, res) => {
  try {
    const org = await getOrganisation(req.venueAccess.organisationId);
    if (!org) return res.status(404).json({ error: "Organisation not found" });
    return res.json({ organisation: org });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const patchOrg = async (req, res) => {
  try {
    const org = await updateOrganisation(
      req.venueAccess.organisationId,
      req.venueAccess,
      req.body || {}
    );
    if (!org) return res.status(404).json({ error: "Organisation not found" });
    return res.json({ organisation: org });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const archiveOrg = async (req, res) => {
  try {
    const ok = await archiveOrganisation(req.venueAccess.organisationId, req.venueAccess);
    if (!ok) return res.status(404).json({ error: "Organisation not found" });
    return res.json({ message: "Organisation archived" });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

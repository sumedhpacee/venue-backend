/**
 * VenueOS — Standalone bootstrap / sports / my venues
 */

import {
  bootstrapVenue,
  listStaffVenues,
  listSports,
  ensureStaffAccount,
} from "../services/venue-bootstrap.service.js";
import { getStaffMe } from "../services/venue-invites.service.js";
import {
  evaluateVenueReadiness,
  loadVenueReadiness,
  markOperationalSetupComplete,
  throwIfPendingInviteBlocksSetup,
  readinessPublicFields,
} from "../services/venue-operational-setup.service.js";
import {
  completeSetupGate,
  requestedVenueFromReq,
  resolveScoredVenueAccess,
  setupStatusPayload,
} from "../services/venue-setup-venue.js";

/** POST /sync — link existing staff_account (login) or create on register intent */
export const syncStaff = async (req, res) => {
  try {
    if (!req.firebaseUid) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { displayName, phone, intent } = req.body || {};
    // Only explicit register may create a brand-new staff row. Login/SSO/session
    // sync must not invent orphan accounts with no venue.
    const createIfMissing = intent === "register";
    const staff = await ensureStaffAccount({
      firebaseUid: req.firebaseUid,
      email: req.firebaseEmail,
      displayName: displayName ?? null,
      phone: phone ?? null,
      createIfMissing,
    });

    const requested = requestedVenueFromReq(req);
    const { access, error } = await resolveScoredVenueAccess(staff.id, requested);
    if (error) {
      return res.status(error.status).json({ error: error.message });
    }

    const venues = await listStaffVenues(staff.id);
    const me = await getStaffMe(staff.id, req.firebaseEmail, requested);
    const hasVenue = venues.length > 0;
    const hasPendingInvite = (me.pendingInvites || []).length > 0;
    // Invitees with pending invites must NOT be treated as new owners
    const isNewOwnerCandidate = !hasVenue && !hasPendingInvite && !me.mustChangePassword;
    const readiness = access?.venueId
      ? await loadVenueReadiness(access.venueId)
      : evaluateVenueReadiness({ hasVenue: false });
    const flags = setupStatusPayload({
      access,
      venues,
      readiness,
      pendingInvites: me.pendingInvites || [],
    });

    return res.json({
      user: {
        id: staff.id,
        firebaseUid: req.firebaseUid,
        email: staff.email ?? req.firebaseEmail,
        phone: staff.phone ?? null,
        displayName: staff.display_name ?? me.displayName ?? null,
        photoURL: null,
        provider: "firebase",
        onboardingStep: flags.operationalSetupComplete ? 9 : 0,
        emailVerified: true,
        role: me.role ?? undefined,
        hasVenue,
        mustChangePassword: me.mustChangePassword,
      },
      isNewUser: isNewOwnerCandidate,
      hasVenue,
      mustChangePassword: me.mustChangePassword,
      pendingInvites: me.pendingInvites,
      staffAccountId: staff.id,
      venues,
      ...flags,
    });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

/** GET /sports — public sports list from VenueOS DB */
export const getSports = async (_req, res) => {
  try {
    const sports = await listSports();
    return res.json({ sports });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Failed to load sports" });
  }
};

/** GET /mine — venues for authenticated VenueOS staff */
export const getMine = async (req, res) => {
  try {
    if (!req.staffAccountId && req.firebaseUid) {
      const staff = await ensureStaffAccount({
        firebaseUid: req.firebaseUid,
        email: req.firebaseEmail,
        createIfMissing: false,
      });
      req.staffAccountId = staff.id;
    }

    const venues = await listStaffVenues(req.staffAccountId);
    return res.json({ venues, hasVenue: venues.length > 0 });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

const resolveStaffAccount = async (req) => {
  if (req.staffAccountId) return { id: req.staffAccountId };
  if (!req.firebaseUid) return null;
  try {
    const staff = await ensureStaffAccount({
      firebaseUid: req.firebaseUid,
      email: req.firebaseEmail,
      createIfMissing: false,
    });
    req.staffAccountId = staff.id;
    return staff;
  } catch (err) {
    if (err?.status === 403) return null;
    throw err;
  }
};

/** GET /setup/status — backend-authoritative setup vs go-live flags */
export const getSetupStatus = async (req, res) => {
  try {
    const staff = await resolveStaffAccount(req);
    if (!staff) {
      if (!req.firebaseUid) {
        return res.status(401).json({ error: "Authentication required" });
      }
      return res.status(403).json({ error: "VenueOS staff account required" });
    }

    const requested = requestedVenueFromReq(req);
    const { access, error } = await resolveScoredVenueAccess(staff.id, requested);
    if (error) {
      return res.status(error.status).json({ error: error.message });
    }

    const venues = await listStaffVenues(staff.id);
    const me = await getStaffMe(staff.id, req.firebaseEmail, requested);
    const readiness = access?.venueId
      ? await loadVenueReadiness(access.venueId)
      : evaluateVenueReadiness({ hasVenue: false });
    return res.json(setupStatusPayload({
      access,
      venues,
      readiness,
      pendingInvites: me.pendingInvites || [],
    }));
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

/** POST /setup/complete — persist operational_setup_completed_at when predicates hold */
export const completeSetup = async (req, res) => {
  try {
    const staff = await resolveStaffAccount(req);
    if (!staff) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const requested = requestedVenueFromReq(req);
    const { access, error } = await resolveScoredVenueAccess(staff.id, requested);
    if (error) {
      return res.status(error.status).json({ error: error.message });
    }

    const gate = completeSetupGate(access);
    if (!gate.ok) {
      if (gate.status === 400) {
        const readiness = evaluateVenueReadiness({ hasVenue: false });
        return res.status(400).json({
          error: gate.message,
          ...readinessPublicFields(readiness, { isOwner: false }),
          venueId: null,
        });
      }
      return res.status(gate.status).json({ error: gate.message });
    }

    const readiness = await markOperationalSetupComplete(gate.venueId);
    return res.json({
      message: "Setup complete",
      ...readinessPublicFields(readiness, { isOwner: true }),
      venueId: gate.venueId,
    });
  } catch (err) {
    return res.status(err.status || 500).json({
      error: err.message || "Failed to complete setup",
      ...(err.readiness ? readinessPublicFields(err.readiness) : {}),
    });
  }
};

/** POST /setup — create org + venue + owner assignment on VenueOS DB */
export const setupVenue = async (req, res) => {
  try {
    if (!req.firebaseUid) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const staff = await resolveStaffAccount(req);
    const me = await getStaffMe(staff.id, req.firebaseEmail);
    const existingVenues = await listStaffVenues(staff.id);
    throwIfPendingInviteBlocksSetup({
      hasVenue: existingVenues.length > 0,
      pendingInvites: me.pendingInvites,
    });

    const {
      name,
      organisationName,
      city,
      state,
      address,
      phone,
      sports,
      openTime,
      closeTime,
      venueType,
      description,
      displayName,
    } = req.body;

    const result = await bootstrapVenue({
      firebaseUid: req.firebaseUid,
      email:       req.firebaseEmail,
      displayName: displayName ?? null,
      phone:       phone ?? null,
      name,
      organisationName,
      city,
      state,
      address,
      openTime,
      closeTime,
      venueType,
      description,
      sportIds: sports,
    });

    // Ensure subsequent requests in this process see staff id
    req.staffAccountId = result.staffAccountId;

    return res.status(result.created ? 201 : 200).json({
      message: result.created ? "Venue created" : "Venue already exists for this account",
      venue:   result.venue,
      venues:  result.venues,
      organisationId: result.organisationId ?? null,
      staffAccountId: result.staffAccountId,
      hasVenue: true,
    });
  } catch (err) {
    console.error("setupVenue error:", err);
    return res.status(err.status || 500).json({ error: err.message || "Failed to setup venue" });
  }
};

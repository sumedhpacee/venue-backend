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

/** POST /sync — ensure staff_account + report venue status (VenueOS only) */
export const syncStaff = async (req, res) => {
  try {
    if (!req.firebaseUid) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const { displayName, phone } = req.body || {};
    const staff = await ensureStaffAccount({
      firebaseUid: req.firebaseUid,
      email: req.firebaseEmail,
      displayName: displayName ?? null,
      phone: phone ?? null,
    });

    const venues = await listStaffVenues(staff.id);
    const me = await getStaffMe(staff.id, req.firebaseEmail);
    const hasVenue = venues.length > 0;
    const hasPendingInvite = (me.pendingInvites || []).length > 0;
    // Invitees with pending invites must NOT be treated as new owners
    const isNewOwnerCandidate = !hasVenue && !hasPendingInvite && !me.mustChangePassword;

    return res.json({
      user: {
        id: staff.id,
        firebaseUid: req.firebaseUid,
        email: staff.email ?? req.firebaseEmail,
        phone: staff.phone ?? null,
        displayName: staff.display_name ?? me.displayName ?? null,
        photoURL: null,
        provider: "firebase",
        onboardingStep: hasVenue ? 9 : 0,
        emailVerified: true,
        role: hasVenue ? undefined : undefined,
        hasVenue,
        mustChangePassword: me.mustChangePassword,
      },
      isNewUser: isNewOwnerCandidate,
      hasVenue,
      mustChangePassword: me.mustChangePassword,
      pendingInvites: me.pendingInvites,
      staffAccountId: staff.id,
      venues,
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
      });
      req.staffAccountId = staff.id;
    }

    const venues = await listStaffVenues(req.staffAccountId);
    return res.json({ venues, hasVenue: venues.length > 0 });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

/** POST /setup — create org + venue + owner assignment on VenueOS DB */
export const setupVenue = async (req, res) => {
  try {
    if (!req.firebaseUid) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const {
      name,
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

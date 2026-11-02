/**
 * Selected-venue resolution for setup/status, sync, and complete.
 * Never scores venues[0]. Unauthorized / invalid headers fail closed.
 */

import { parseRequestedVenueId, resolveVenueAccess as defaultResolveVenueAccess } from "./venue-access.service.js";
import { isOwnerRoleName, readinessPublicFields } from "./venue-operational-setup.service.js";

/**
 * @param {string} staffAccountId
 * @param {string|number|null|undefined} requestedVenueId
 * @param {{ resolveVenueAccess?: typeof defaultResolveVenueAccess }} [options]
 * @returns {Promise<{ access: object | null, error: { status: number, message: string } | null }>}
 */
export async function resolveScoredVenueAccess(
  staffAccountId,
  requestedVenueId,
  { resolveVenueAccess = defaultResolveVenueAccess } = {},
) {
  const parsed = parseRequestedVenueId(requestedVenueId);
  if (parsed.kind === "invalid") {
    return { access: null, error: { status: 400, message: "Invalid venue" } };
  }

  const access = await resolveVenueAccess(
    staffAccountId,
    null,
    parsed.kind === "valid" ? parsed.venueId : null,
  );

  if (parsed.kind === "valid" && !access) {
    return {
      access: null,
      error: { status: 403, message: "Venue not found or access denied" },
    };
  }

  return { access: access ?? null, error: null };
}

export function requestedVenueFromReq(req) {
  return req?.headers?.["x-venue-id"] ?? req?.query?.venueId ?? null;
}

export function setupStatusPayload({ access, venues, readiness, pendingInvites }) {
  const isOwner = isOwnerRoleName(access?.role);
  return {
    ...readinessPublicFields(readiness, { isOwner }),
    hasVenue: (venues?.length ?? 0) > 0,
    venueId: access?.venueId ?? null,
    pendingInvites: pendingInvites || [],
  };
}

export function completeSetupGate(access) {
  if (!access?.venueId) {
    return { ok: false, status: 400, message: "Venue is not operationally complete" };
  }
  if (!isOwnerRoleName(access.role)) {
    return { ok: false, status: 403, message: "Only owners can complete setup" };
  }
  return { ok: true, venueId: access.venueId };
}

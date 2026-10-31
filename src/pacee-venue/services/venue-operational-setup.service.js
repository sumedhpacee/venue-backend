/**
 * VenueOS operational setup and go-live readiness.
 * Backend source of truth: hasVenue is not setup complete.
 */

import { venueDb } from "../../config/db-venue.js";
import { normalizeRoleName } from "./venue-role-defaults.js";

const toHm = (value) => {
  if (value == null) return "";
  const s = String(value);
  return s.length >= 5 ? s.slice(0, 5) : s;
};

const hourSlots = (openTime, closeTime) => {
  const open = toHm(openTime);
  const close = toHm(closeTime);
  if (!open || !close) return [];
  const [openH, openM] = open.split(":").map(Number);
  const [closeH] = close.split(":").map(Number);
  if (![openH, openM, closeH].every(Number.isFinite)) return [];
  const firstSlotH = openM > 0 ? openH + 1 : openH;
  const lastSlotH = closeH - 1;
  const slots = [];
  for (let h = firstSlotH; h <= lastSlotH; h++) {
    slots.push(`${String(h).padStart(2, "0")}:00`);
  }
  return slots;
};

const windowMatches = (startHm, window) => {
  const start = toHm(window.startTime ?? window.start_time);
  const end = toHm(window.endTime ?? window.end_time);
  return Boolean(start && end && startHm >= start && startHm < end);
};

export const pricingWindowsCoverHours = (openTime, closeTime, windows = []) => {
  const slots = hourSlots(openTime, closeTime);
  if (slots.length === 0) return false;
  return slots.every((startHm) => windows.some((w) => windowMatches(startHm, w)));
};

export const isOwnerRoleName = (name) => {
  const n = normalizeRoleName(name);
  return n === "owner" || n === "organisation owner";
};

export const PENDING_INVITE_SETUP_ERROR = "Pending invite must be accepted first";

export const throwIfPendingInviteBlocksSetup = ({ hasVenue = false, pendingInvites = [] } = {}) => {
  if (!hasVenue && (pendingInvites || []).length > 0) {
    throw Object.assign(new Error(PENDING_INVITE_SETUP_ERROR), { status: 409 });
  }
};

export const resolveOrganisationName = (organisationName, venueName) => {
  const org = String(organisationName || "").trim();
  if (org) return org;
  return String(venueName || "").trim();
};

export const assertOperationalSetupComplete = (readiness) => {
  if (!readiness?.operationalSetupComplete) {
    throw Object.assign(
      new Error("Venue is not operationally complete"),
      { status: 400, readiness },
    );
  }
  return readiness;
};

export const readinessPublicFields = (readiness = {}, { isOwner = false } = {}) => ({
  setupStatus: readiness.setupStatus ?? "no_venue",
  goLiveStatus: readiness.goLiveStatus ?? "not_applicable",
  missingSetup: readiness.missingSetup ?? [],
  missingGoLive: readiness.missingGoLive ?? [],
  operationalSetupComplete: Boolean(readiness.operationalSetupComplete),
  goLiveReady: Boolean(readiness.goLiveReady),
  live: false,
  isOwner: Boolean(isOwner),
});

const emptyResult = (setupStatus, goLiveStatus) => ({
  setupStatus,
  goLiveStatus,
  missingSetup: setupStatus === "no_venue" ? ["venue"] : [],
  missingGoLive: [],
  operationalSetupComplete: false,
  goLiveReady: false,
  live: false,
});

export const evaluateVenueReadiness = (input = {}) => {
  if (!input.hasVenue) {
    return emptyResult("no_venue", "not_applicable");
  }

  const missingSetup = [];
  if (!String(input.name || "").trim()) missingSetup.push("name");
  if (!String(input.city || "").trim()) missingSetup.push("city");
  if (!String(input.address || "").trim()) missingSetup.push("address");
  if (!toHm(input.openTime) || !toHm(input.closeTime)) missingSetup.push("hours");
  if (!Number(input.sportCount)) missingSetup.push("sports");
  if (!Number(input.activeFacilityCount)) missingSetup.push("facility");

  if (missingSetup.length > 0) {
    return {
      setupStatus: "setup_incomplete",
      goLiveStatus: "not_applicable",
      missingSetup,
      missingGoLive: [],
      operationalSetupComplete: false,
      goLiveReady: false,
      live: false,
    };
  }

  const missingGoLive = [];
  const windows = Array.isArray(input.pricingWindows) ? input.pricingWindows : [];
  if (!pricingWindowsCoverHours(input.openTime, input.closeTime, windows)) {
    missingGoLive.push("pricing");
  }
  if (!input.hasBankAccount) {
    missingGoLive.push("bank");
  }

  const goLiveReady = missingGoLive.length === 0;
  return {
    setupStatus: "setup_complete",
    goLiveStatus: goLiveReady ? "go_live_ready" : "go_live_incomplete",
    missingSetup: [],
    missingGoLive,
    operationalSetupComplete: true,
    goLiveReady,
    live: false,
  };
};

export const loadVenueReadiness = async (venueId) => {
  if (venueId == null) {
    return evaluateVenueReadiness({ hasVenue: false });
  }

  const venueRows = await venueDb`
    SELECT id, name, city, address, open_time, close_time
    FROM venues
    WHERE id = ${venueId}
      AND deleted_at IS NULL
    LIMIT 1;
  `;
  if (!venueRows[0]) {
    return evaluateVenueReadiness({ hasVenue: false });
  }
  const venue = venueRows[0];

  const [sportRows, facilityRows, pricingRows, bankRows] = await Promise.all([
    venueDb`SELECT COUNT(*)::int AS n FROM venue_sports WHERE venue_id = ${venueId};`,
    venueDb`
      SELECT COUNT(*)::int AS n FROM facilities
      WHERE venue_id = ${venueId} AND status = 'active';
    `,
    venueDb`
      SELECT start_time, end_time, price
      FROM venue_pricing
      WHERE venue_id = ${venueId}
      ORDER BY start_time ASC;
    `,
    venueDb`
      SELECT COUNT(*)::int AS n FROM venue_bank_accounts
      WHERE venue_id = ${venueId}
        AND COALESCE(TRIM(account_name), '') <> ''
        AND COALESCE(TRIM(ifsc), '') <> ''
        AND account_number_encrypted IS NOT NULL;
    `,
  ]);

  return evaluateVenueReadiness({
    hasVenue: true,
    name: venue.name,
    city: venue.city,
    address: venue.address,
    openTime: venue.open_time,
    closeTime: venue.close_time,
    sportCount: sportRows[0]?.n ?? 0,
    activeFacilityCount: facilityRows[0]?.n ?? 0,
    pricingWindows: pricingRows.map((r) => ({
      startTime: r.start_time,
      endTime: r.end_time,
      price: r.price,
    })),
    hasBankAccount: Number(bankRows[0]?.n) > 0,
  });
};

export const markOperationalSetupComplete = async (venueId) => {
  const readiness = assertOperationalSetupComplete(await loadVenueReadiness(venueId));
  await venueDb`
    UPDATE venues
    SET operational_setup_completed_at = COALESCE(operational_setup_completed_at, NOW()),
        updated_at = NOW()
    WHERE id = ${venueId};
  `;
  return readiness;
};

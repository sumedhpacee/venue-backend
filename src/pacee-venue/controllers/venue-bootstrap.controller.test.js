import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  completeSetupGate,
  resolveScoredVenueAccess,
  setupStatusPayload,
} from "../services/venue-setup-venue.js";
import { evaluateVenueReadiness } from "../services/venue-operational-setup.service.js";

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, "venue-bootstrap.controller.js"), "utf8");
const invitesSrc = readFileSync(join(dir, "venue-invites.controller.js"), "utf8");
const invitesServiceSrc = readFileSync(
  join(dir, "../services/venue-invites.service.js"),
  "utf8",
);

describe("syncStaff account creation gate", () => {
  it("only creates a staff row when intent is register", () => {
    assert.match(src, /const createIfMissing = intent === "register"/);
    assert.match(src, /createIfMissing/);
  });

  it("getMine and setup status resolve without inserting orphan staff rows", () => {
    assert.match(src, /createIfMissing:\s*false/);
  });
});

describe("setup routes do not score venues[0]", () => {
  it("getSetupStatus / syncStaff / completeSetup source never uses venues[0]", () => {
    const setupFns = src
      .split("export const setupVenue")[0]
      .replace(/\/\*\* GET \/mine[\s\S]*?^};/m, "");
    assert.doesNotMatch(setupFns, /venues\[0\]/);
    assert.match(src, /resolveScoredVenueAccess/);
    assert.match(src, /requestedVenueFromReq/);
  });

  it("getMe forwards x-venue-id into getStaffMe", () => {
    assert.match(invitesSrc, /getStaffMe\(req\.staffAccountId, req\.firebaseEmail, req\.headers\["x-venue-id"\] \|\| req\.query\?\.venueId\)/);
    assert.match(invitesServiceSrc, /getStaffMe = async \(staffAccountId, firebaseEmail, requestedVenueId\)/);
  });
});

describe("two venues, different readiness and ownership", () => {
  const venues = [
    { id: 10, name: "Oldest incomplete" },
    { id: 20, name: "Newest complete" },
  ];
  const readinessByVenue = {
    10: evaluateVenueReadiness({
      hasVenue: true,
      name: "Oldest incomplete",
      city: "Pune",
      address: "A",
      openTime: "08:00",
      closeTime: "22:00",
      sportCount: 0,
      activeFacilityCount: 0,
    }),
    20: evaluateVenueReadiness({
      hasVenue: true,
      name: "Newest complete",
      city: "Pune",
      address: "B",
      openTime: "08:00",
      closeTime: "22:00",
      sportCount: 1,
      activeFacilityCount: 1,
      pricingWindows: [{ startTime: "08:00", endTime: "22:00", price: 500 }],
      hasBankAccount: true,
    }),
  };

  async function score(requested) {
    const { access, error } = await resolveScoredVenueAccess("staff-1", requested, {
      resolveVenueAccess: async (_staff, _uid, requestedVenueId) => {
        if (requestedVenueId === 20) return { venueId: 20, role: "staff" };
        if (requestedVenueId === 10) return { venueId: 10, role: "owner" };
        if (requestedVenueId == null) return { venueId: 20, role: "staff" };
        return null;
      },
    });
    if (error) return { error };
    const readiness = access?.venueId
      ? readinessByVenue[access.venueId]
      : evaluateVenueReadiness({ hasVenue: false });
    return { payload: setupStatusPayload({ access, venues, readiness, pendingInvites: [] }) };
  }

  it("scores Venue B when B is selected", async () => {
    const { payload, error } = await score(20);
    assert.equal(error, undefined);
    assert.equal(payload.venueId, 20);
    assert.equal(payload.isOwner, false);
    assert.equal(payload.operationalSetupComplete, true);
  });

  it("scores Venue A when A is selected and B completion does not unlock A", async () => {
    const { payload } = await score(10);
    assert.equal(payload.venueId, 10);
    assert.equal(payload.isOwner, true);
    assert.equal(payload.operationalSetupComplete, false);
    assert.ok(payload.missingSetup.length > 0);
  });

  it("only the owner of the scored venue may complete setup", async () => {
    const b = await resolveScoredVenueAccess("staff-1", 20, {
      resolveVenueAccess: async () => ({ venueId: 20, role: "staff" }),
    });
    assert.deepEqual(completeSetupGate(b.access), {
      ok: false,
      status: 403,
      message: "Only owners can complete setup",
    });
    const a = await resolveScoredVenueAccess("staff-1", 10, {
      resolveVenueAccess: async () => ({ venueId: 10, role: "owner" }),
    });
    assert.deepEqual(completeSetupGate(a.access), { ok: true, venueId: 10 });
  });
});

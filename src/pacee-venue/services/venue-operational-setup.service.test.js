import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";

const {
  evaluateVenueReadiness,
  pricingWindowsCoverHours,
  throwIfPendingInviteBlocksSetup,
  resolveOrganisationName,
  assertOperationalSetupComplete,
} = await import("./venue-operational-setup.service.js");

const completeSetup = {
  hasVenue: true,
  name: "Indiranagar Arena",
  city: "Bengaluru",
  address: "12 100 Feet Rd",
  openTime: "06:00",
  closeTime: "22:00",
  sportCount: 1,
  activeFacilityCount: 1,
};

describe("evaluateVenueReadiness", () => {
  it("treats hasVenue alone as setup_incomplete, not complete", () => {
    const result = evaluateVenueReadiness({
      hasVenue: true,
      name: "X",
      city: "Y",
      address: "Z",
      openTime: "06:00",
      closeTime: "22:00",
      sportCount: 0,
      activeFacilityCount: 0,
    });
    assert.equal(result.setupStatus, "setup_incomplete");
    assert.equal(result.operationalSetupComplete, false);
    assert.equal(result.goLiveReady, false);
    assert.ok(result.missingSetup.includes("facility"));
    assert.ok(result.missingSetup.includes("sports"));
  });

  it("returns no_venue when no venue exists", () => {
    const result = evaluateVenueReadiness({ hasVenue: false });
    assert.equal(result.setupStatus, "no_venue");
    assert.equal(result.goLiveStatus, "not_applicable");
    assert.equal(result.operationalSetupComplete, false);
  });

  it("is setup_incomplete when facility and sports exist but windows do not cover hours", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [],
      hasBankAccount: false,
    });
    assert.equal(result.setupStatus, "setup_incomplete");
    assert.equal(result.operationalSetupComplete, false);
    assert.equal(result.goLiveReady, false);
    assert.ok(result.missingSetup.includes("pricing"));
    assert.equal(result.missingGoLive.includes("pricing"), false);
  });

  it("does not treat the ₹500 booking fallback as configured pricing", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [],
      hasBankAccount: true,
    });
    assert.equal(result.setupStatus, "setup_incomplete");
    assert.equal(result.operationalSetupComplete, false);
    assert.equal(result.goLiveReady, false);
    assert.ok(result.missingSetup.includes("pricing"));
    assert.equal(result.missingGoLive.includes("pricing"), false);
  });

  it("is setup_complete and go_live_incomplete when windows cover hours but bank is missing", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [
        { startTime: "06:00", endTime: "18:00", price: 500 },
        { startTime: "18:00", endTime: "22:00", price: 800 },
      ],
      hasBankAccount: false,
    });
    assert.equal(result.setupStatus, "setup_complete");
    assert.equal(result.operationalSetupComplete, true);
    assert.equal(result.goLiveStatus, "go_live_incomplete");
    assert.equal(result.goLiveReady, false);
    assert.deepEqual(result.missingGoLive, ["bank"]);
    assert.equal(result.missingSetup.includes("pricing"), false);
  });

  it("is go_live_ready when time windows cover operating hours and a bank row exists", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [
        { startTime: "06:00", endTime: "18:00", price: 500 },
        { startTime: "18:00", endTime: "22:00", price: 800 },
      ],
      hasBankAccount: true,
    });
    assert.equal(result.setupStatus, "setup_complete");
    assert.equal(result.goLiveStatus, "go_live_ready");
    assert.equal(result.goLiveReady, true);
    assert.deepEqual(result.missingGoLive, []);
    assert.equal(result.live, false);
  });

  it("never reports PACEE public live", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [{ startTime: "06:00", endTime: "22:00", price: 500 }],
      hasBankAccount: true,
    });
    assert.equal(result.live, false);
  });
});

describe("setup API guards", () => {
  it("blocks POST /setup for invitees with a pending invite and no assignment", () => {
    assert.throws(
      () => throwIfPendingInviteBlocksSetup({
        hasVenue: false,
        pendingInvites: [{ id: "inv-1" }],
      }),
      (err) => err.status === 409 && err.message === "Pending invite must be accepted first",
    );
  });

  it("does not block idempotent setup when the account already has a venue", () => {
    assert.doesNotThrow(() => throwIfPendingInviteBlocksSetup({
      hasVenue: true,
      pendingInvites: [{ id: "inv-1" }],
    }));
  });

  it("writes organisationName in preference to the venue name", () => {
    assert.equal(resolveOrganisationName("SmashZone Sports", "Arena One"), "SmashZone Sports");
    assert.equal(resolveOrganisationName("  ", "Arena One"), "Arena One");
  });

  it("rejects setup complete when there is no active facility", () => {
    const readiness = evaluateVenueReadiness({
      ...completeSetup,
      activeFacilityCount: 0,
    });
    assert.throws(
      () => assertOperationalSetupComplete(readiness),
      (err) => err.status === 400 && err.message.includes("not operationally complete"),
    );
  });
});

describe("pricingWindowsCoverHours", () => {
  it("requires every hour from open to close to match a window", () => {
    assert.equal(
      pricingWindowsCoverHours("06:00", "22:00", [{ startTime: "06:00", endTime: "18:00", price: 500 }]),
      false,
    );
    assert.equal(
      pricingWindowsCoverHours("06:00", "22:00", [
        { startTime: "06:00", endTime: "18:00", price: 500 },
        { startTime: "18:00", endTime: "22:00", price: 800 },
      ]),
      true,
    );
  });

  it("treats overlapping windows as incomplete pricing", () => {
    assert.equal(
      pricingWindowsCoverHours("06:00", "22:00", [
        { startTime: "06:00", endTime: "22:00", price: 500 },
        { startTime: "18:00", endTime: "22:00", price: 800 },
      ]),
      false,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";

const {
  evaluateVenueReadiness,
  pricingWindowsCoverHours,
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

  it("marks setup_complete when identity, sports, and an active facility exist", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [],
      hasBankAccount: false,
    });
    assert.equal(result.setupStatus, "setup_complete");
    assert.equal(result.operationalSetupComplete, true);
    assert.equal(result.goLiveStatus, "go_live_incomplete");
    assert.equal(result.goLiveReady, false);
    assert.ok(result.missingGoLive.includes("pricing"));
    assert.ok(result.missingGoLive.includes("bank"));
  });

  it("does not treat the ₹500 booking fallback as configured pricing", () => {
    const result = evaluateVenueReadiness({
      ...completeSetup,
      pricingWindows: [],
      hasBankAccount: true,
    });
    assert.equal(result.goLiveReady, false);
    assert.ok(result.missingGoLive.includes("pricing"));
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
});

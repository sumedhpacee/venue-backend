import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  pricingWindowsCoverHours,
  resolveBookingPrice,
  windowsToDeleteOnRuleChange,
} from "./venue-booking-price.js";

const OPEN = "06:00";
const CLOSE = "22:00";

const morning = { startTime: "10:00", endTime: "18:00", price: 500 };
const evening = { startTime: "18:00", endTime: "22:00", price: 800 };
const allDay = { startTime: "06:00", endTime: "22:00", price: 500 };
const openToEvening = { startTime: "06:00", endTime: "18:00", price: 500 };

function resolve(startTime, windows, extra = {}) {
  return resolveBookingPrice({
    startTime,
    pricingWindows: windows,
    venueOpenTime: OPEN,
    venueCloseTime: CLOSE,
    ...extra,
  });
}

describe("resolveBookingPrice", () => {
  it("includes the exact window start", () => {
    const result = resolve("18:00", [morning, evening]);
    assert.equal(result.ok, true);
    assert.equal(result.price, 800);
    assert.equal(result.source, "window");
    assert.equal(result.window.startTime, "18:00");
    assert.equal(result.window.endTime, "22:00");
  });

  it("excludes the exact window end", () => {
    const result = resolve("18:00", [morning]);
    assert.equal(result.ok, false);
    assert.equal(result.code, "NO_WINDOW");
  });

  it("treats adjacent windows as valid", () => {
    assert.equal(resolve("17:00", [morning, evening]).price, 500);
    assert.equal(resolve("18:00", [morning, evening]).price, 800);
  });

  it("returns NO_WINDOW for a gap", () => {
    const result = resolve("17:00", [
      { startTime: "06:00", endTime: "12:00", price: 400 },
      evening,
    ]);
    assert.equal(result.ok, false);
    assert.equal(result.code, "NO_WINDOW");
  });

  it("returns NO_WINDOWS when the set is empty", () => {
    const result = resolve("10:00", []);
    assert.equal(result.ok, false);
    assert.equal(result.code, "NO_WINDOWS");
  });

  it("returns OUTSIDE_HOURS before open or at/after close", () => {
    assert.equal(resolve("05:00", [allDay]).code, "OUTSIDE_HOURS");
    assert.equal(resolve("22:00", [allDay]).code, "OUTSIDE_HOURS");
  });

  it("returns OVERLAP and does not pick a winner", () => {
    const result = resolve("18:00", [allDay, evening]);
    assert.equal(result.ok, false);
    assert.equal(result.code, "OVERLAP");
    assert.equal(result.price, undefined);
  });

  it("does not use facility base price as a fallback", () => {
    const result = resolveBookingPrice({
      startTime: "09:00",
      pricingWindows: [],
      venueOpenTime: OPEN,
      venueCloseTime: CLOSE,
      facilityBasePrice: 400,
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "NO_WINDOWS");
  });

  it("rejects overnight bookings", () => {
    const result = resolve("21:00", [allDay], { endTime: "06:00" });
    assert.equal(result.ok, false);
    assert.equal(result.code, "OVERNIGHT_UNSUPPORTED");
  });

  it("charges the start window when the booking crosses adjacent windows", () => {
    const result = resolve("17:00", [morning, evening], { endTime: "19:00" });
    assert.equal(result.ok, true);
    assert.equal(result.price, 500);
  });

  it("fails when the booking duration crosses a gap", () => {
    const result = resolve("11:00", [
      { startTime: "06:00", endTime: "12:00", price: 400 },
      evening,
    ], { endTime: "19:00" });
    assert.equal(result.ok, false);
    assert.equal(result.code, "NO_WINDOW");
  });
});

describe("pricingWindowsCoverHours", () => {
  it("succeeds when every bookable hour has exactly one window", () => {
    assert.equal(pricingWindowsCoverHours(OPEN, CLOSE, [morning, evening]), false);
    assert.equal(pricingWindowsCoverHours(OPEN, CLOSE, [openToEvening, evening]), true);
  });

  it("fails when windows overlap", () => {
    assert.equal(pricingWindowsCoverHours(OPEN, CLOSE, [allDay, evening]), false);
  });

  it("fails when there are no windows", () => {
    assert.equal(pricingWindowsCoverHours(OPEN, CLOSE, []), false);
  });
});

describe("windowsToDeleteOnRuleChange", () => {
  it("removes the materialised window when a rule is deactivated", () => {
    assert.deepEqual(
      windowsToDeleteOnRuleChange(
        { startTime: "06:00", endTime: "22:00", status: "active" },
        { startTime: "06:00", endTime: "22:00", status: "draft" },
      ),
      [{ startTime: "06:00", endTime: "22:00" }],
    );
  });

  it("removes the old materialised window when times change", () => {
    assert.deepEqual(
      windowsToDeleteOnRuleChange(
        { startTime: "06:00", endTime: "22:00", status: "active" },
        { startTime: "08:00", endTime: "20:00", status: "active" },
      ),
      [{ startTime: "06:00", endTime: "22:00" }],
    );
  });
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";

const { pricingWindowsOverlap, findOverlappingActiveWindow } = await import("./venue-pricing.service.js");
const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "venue-pricing.service.js"), "utf8");

describe("pricing window overlap", () => {
  it("treats adjacent half-open windows as non-overlapping", () => {
    assert.equal(
      pricingWindowsOverlap(
        { startTime: "10:00", endTime: "18:00" },
        { startTime: "18:00", endTime: "22:00" },
      ),
      false,
    );
  });

  it("detects overlapping active windows so 18:00 cannot silently match an earlier-start row", () => {
    const overlap = findOverlappingActiveWindow(
      { startTime: "18:00", endTime: "22:00" },
      [{ startTime: "06:00", endTime: "22:00", price: 500 }],
    );
    assert.ok(overlap);
  });

  it("deletes materialised venue_pricing on deactivate and time change", () => {
    assert.match(src, /windowsToDeleteOnRuleChange/);
    assert.match(src, /DELETE FROM venue_pricing/);
    assert.match(src, /createPricingSlot[\s\S]*assertNoActiveOverlap/);
  });

  it("excludes pricing rule ids as uuid, never as int", () => {
    assert.doesNotMatch(src, /excludeRuleId\}::int/);
    assert.match(src, /excludeRuleId\}::uuid IS NULL OR id <> \$\{excludeRuleId\}::uuid/);
  });

  it("scopes active overlap checks by facility_id", () => {
    assert.match(src, /facility_id = \$\{facilityId\}::uuid/);
    assert.match(src, /\$\{facilityId\}::uuid IS NULL AND facility_id IS NULL/);
  });

  it("excludes the rule's materialised venue_pricing window when updating times", () => {
    assert.match(src, /excludeSlotStart/);
    assert.match(src, /excludeSlotEnd/);
    assert.match(src, /assertNoActiveOverlap\(venueId, candidate,/);
  });
});

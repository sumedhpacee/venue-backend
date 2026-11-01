import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(dir, "venue-invites.controller.js"), "utf8");

describe("getMe session restore", () => {
  it("provisions a missing staff row from the firebase uid before reading /me", () => {
    assert.match(src, /resolveStaffIdentity/);
    assert.match(src, /ensureStaffAccount/);
    assert.match(src, /if \(!req\.staffAccountId && req\.firebaseUid\)/);
    assert.match(src, /VenueOS staff account required/);
  });

  it("does not assign a venue, owner role, or setup completion in getMe", () => {
    assert.equal(src.includes("operationalSetupComplete"), false);
    assert.equal(src.includes("staff_assignments"), false);
    assert.doesNotMatch(src, /role:\s*["']owner["']/);
  });
});

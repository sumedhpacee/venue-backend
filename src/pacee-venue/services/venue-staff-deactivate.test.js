import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shouldDeactivateAccountAfterVenueRemoval } from "./venue-staff.service.js";

describe("shouldDeactivateAccountAfterVenueRemoval", () => {
  it("keeps the account active when other venue assignments remain", () => {
    assert.equal(shouldDeactivateAccountAfterVenueRemoval(true), false);
  });

  it("deactivates the account only when this was the last active assignment", () => {
    assert.equal(shouldDeactivateAccountAfterVenueRemoval(false), true);
  });
});

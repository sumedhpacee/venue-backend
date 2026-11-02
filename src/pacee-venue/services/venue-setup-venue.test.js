import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveScoredVenueAccess } from "./venue-setup-venue.js";

function accessFor(venueId, role) {
  return { venueId, role, staffAccountId: "staff-1" };
}

describe("resolveScoredVenueAccess", () => {
  it("uses an authorized explicit venue header", async () => {
    const { access, error } = await resolveScoredVenueAccess("staff-1", 20, {
      resolveVenueAccess: async (_staff, _uid, requested) => {
        assert.equal(requested, 20);
        return accessFor(20, "staff");
      },
    });
    assert.equal(error, null);
    assert.equal(access.venueId, 20);
  });

  it("denies an unauthorized explicit header without falling back", async () => {
    const { access, error } = await resolveScoredVenueAccess("staff-1", 20, {
      resolveVenueAccess: async (_staff, _uid, requested) => {
        assert.equal(requested, 20);
        return null;
      },
    });
    assert.equal(access, null);
    assert.equal(error.status, 403);
    assert.notEqual(access?.venueId, 10);
  });

  it("rejects a malformed venue header", async () => {
    let called = 0;
    const { access, error } = await resolveScoredVenueAccess("staff-1", "not-a-id", {
      resolveVenueAccess: async () => {
        called += 1;
        return accessFor(10, "owner");
      },
    });
    assert.equal(called, 0);
    assert.equal(access, null);
    assert.equal(error.status, 400);
  });

  it("uses the newest-assignment default when the header is absent, never the oldest venue", async () => {
    const { access, error } = await resolveScoredVenueAccess("staff-1", null, {
      resolveVenueAccess: async (_staff, _uid, requested) => {
        assert.equal(requested, null);
        return accessFor(20, "staff");
      },
    });
    assert.equal(error, null);
    assert.equal(access.venueId, 20);
    assert.notEqual(access.venueId, 10);
  });

  it("returns no venue and no error when the default assignment is empty", async () => {
    const { access, error } = await resolveScoredVenueAccess("staff-1", undefined, {
      resolveVenueAccess: async () => null,
    });
    assert.equal(access, null);
    assert.equal(error, null);
  });
});

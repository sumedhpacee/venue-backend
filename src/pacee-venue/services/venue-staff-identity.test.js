import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveStaffIdentity } from "./venue-staff-identity.js";

describe("resolveStaffIdentity", () => {
  it("returns the existing staff id without provisioning", async () => {
    let called = 0;
    const req = { staffAccountId: "staff-1", firebaseUid: "uid-1" };
    const staff = await resolveStaffIdentity(req, async () => {
      called += 1;
      return { id: "new" };
    });
    assert.equal(staff.id, "staff-1");
    assert.equal(called, 0);
  });

  it("links an existing staff identity when firebase uid exists and staff is missing on req", async () => {
    const req = { staffAccountId: null, firebaseUid: "uid-2", firebaseEmail: "a@b.com" };
    const staff = await resolveStaffIdentity(req, async ({ firebaseUid, email, createIfMissing }) => {
      assert.equal(firebaseUid, "uid-2");
      assert.equal(email, "a@b.com");
      assert.equal(createIfMissing, false);
      return { id: "created-1" };
    });
    assert.equal(staff.id, "created-1");
    assert.equal(req.staffAccountId, "created-1");
  });

  it("does not invent a venue, role, or setup flag while provisioning", async () => {
    const req = { firebaseUid: "uid-3" };
    const staff = await resolveStaffIdentity(req, async (args) => {
      assert.deepEqual(Object.keys(args).sort(), ["createIfMissing", "email", "firebaseUid"]);
      assert.equal(args.createIfMissing, false);
      return { id: "created-2" };
    });
    assert.deepEqual(Object.keys(staff), ["id"]);
    assert.equal(req.venueId, undefined);
    assert.equal(req.role, undefined);
    assert.equal(req.operationalSetupComplete, undefined);
  });

  it("returns null when there is no firebase uid", async () => {
    const req = { staffAccountId: null };
    const staff = await resolveStaffIdentity(req, async () => ({ id: "nope" }));
    assert.equal(staff, null);
  });
});

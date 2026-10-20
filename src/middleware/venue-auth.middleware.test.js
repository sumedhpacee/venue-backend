import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  fetchLiveStaffAccount,
  inactiveStaffMayUsePath,
  setStaffAuthCache,
  invalidateStaffAuthCache,
} from "./venue-auth.middleware.js";

function fakeDb(row) {
  let queries = 0;
  const db = (strings, ..._values) => {
    queries += 1;
    const sql = strings.join(" ").toLowerCase();
    if (sql.includes("from staff_accounts")) {
      return Promise.resolve(row ? [row] : []);
    }
    return Promise.resolve([]);
  };
  db.queryCount = () => queries;
  return db;
}

describe("fetchLiveStaffAccount", () => {
  beforeEach(() => invalidateStaffAuthCache());

  it("reads status from the database even when staffCache says active", async () => {
    setStaffAuthCache("uid-1", "staff-1", "active");
    const db = fakeDb({ id: "staff-1", status: "inactive" });
    const live = await fetchLiveStaffAccount("uid-1", "a@b.com", db);
    assert.equal(live.id, "staff-1");
    assert.equal(live.status, "inactive");
    assert.ok(db.queryCount() >= 1, "must query staff_accounts on every call");
  });

  it("does not treat a JWT-cached id as active without a DB row", async () => {
    const db = fakeDb(null);
    const live = await fetchLiveStaffAccount("uid-missing", null, db);
    assert.equal(live, null);
  });
});

describe("inactiveStaffMayUsePath", () => {
  it("allows invite accept only", () => {
    assert.equal(inactiveStaffMayUsePath("/api/v1/venue-dashboard/invites/accept"), true);
    assert.equal(inactiveStaffMayUsePath("/api/v1/venue-dashboard/staff/me"), false);
    assert.equal(inactiveStaffMayUsePath("/api/v1/venue-dashboard/equipment"), false);
  });
});

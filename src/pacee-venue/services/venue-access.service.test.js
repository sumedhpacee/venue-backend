import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  parseRequestedVenueId,
  resolveVenueAccess,
  resolveExplicitVenueContext,
  venueBelongsToOrganisation,
  hasPermission,
  invalidateVenueAccessCache,
} from "./venue-access.service.js";

const ORG_A = "org-a";
const ORG_B = "org-b";
const ROLE_STAFF = "role-staff";
const ROLE_MANAGER = "role-manager";
const ROLE_OWNER = "role-owner";
const STAFF_ID = "staff-1";
const OWNER_ID = "owner-1";
const MANAGER_ID = "manager-1";

/**
 * Minimal tagged-template double for neon-style `db\`...\``.
 * Handlers inspect normalized SQL + bound values.
 */
function createFakeDb(state) {
  const db = (strings, ...values) => {
    const sql = strings.join(" ").replace(/\s+/g, " ").trim().toLowerCase();
    return Promise.resolve(state.query(sql, values));
  };
  return db;
}

function activeAssignmentRows(staffAccountId, venueId) {
  if (staffAccountId === STAFF_ID && venueId === 10) {
    return [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_STAFF,
        role: "staff",
      },
    ];
  }
  if (staffAccountId === MANAGER_ID && venueId === 10) {
    return [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_MANAGER,
        role: "manager",
      },
    ];
  }
  if (staffAccountId === OWNER_ID && venueId === 10) {
    return [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_OWNER,
        role: "owner",
      },
    ];
  }
  return [];
}

function defaultState() {
  const venues = new Map([
    [10, { id: 10, organisation_id: ORG_A, deleted_at: null }],
    [20, { id: 20, organisation_id: ORG_A, deleted_at: null }],
    [99, { id: 99, organisation_id: ORG_B, deleted_at: null }],
  ]);

  // Org membership via any assignment link (org, venue)
  const orgVenueLinks = new Set([`${ORG_A}:10`, `${ORG_A}:20`, `${ORG_B}:99`]);

  const ownerAssignments = {
    [OWNER_ID]: [
      {
        organisation_id: ORG_A,
        role_id: ROLE_OWNER,
        role: "owner",
      },
    ],
  };

  const defaultVenueAssignments = {
    [STAFF_ID]: [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_STAFF,
        role: "staff",
      },
    ],
    [MANAGER_ID]: [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_MANAGER,
        role: "manager",
      },
    ],
    [OWNER_ID]: [
      {
        venue_id: 10,
        organisation_id: ORG_A,
        role_id: ROLE_OWNER,
        role: "owner",
      },
    ],
  };

  const rolePermissions = {
    [ROLE_STAFF]: [{ key: "bookings.read" }, { key: "bookings.create" }],
    [ROLE_MANAGER]: [
      { key: "bookings.read" },
      { key: "bookings.create" },
      { key: "staff.invite" },
    ],
    [ROLE_OWNER]: [
      { key: "roles.manage" },
      { key: "staff.invite" },
      { key: "staff.read" },
      { key: "org.read" },
      { key: "venue.read" },
      { key: "bookings.read" },
    ],
  };

  return {
    venues,
    orgVenueLinks,
    ownerAssignments,
    defaultVenueAssignments,
    rolePermissions,
    inactiveOnlyStaff: null,
    query(sql, values) {
      // Specific venue assignment for staff
      if (
        sql.includes("from staff_assignments sa") &&
        sql.includes("join roles r") &&
        sql.includes("sa.venue_id") &&
        sql.includes("sa.active") &&
        values.length >= 2 &&
        typeof values[1] === "number"
      ) {
        const [staffAccountId, venueId] = values;
        // Owner-list query has lower(r.name) and no venue_id equality on sa.venue_id = $num only...
        if (sql.includes("lower(r.name)") || sql.includes("organisation owner")) {
          return this.ownerAssignments[staffAccountId] || [];
        }
        return activeAssignmentRows(staffAccountId, venueId);
      }

      // Owner assignments (explicit path) — detect by owner name filter
      if (
        sql.includes("from staff_assignments sa") &&
        sql.includes("join roles r") &&
        (sql.includes("lower(r.name) = 'owner'") || sql.includes("organisation owner"))
      ) {
        const [staffAccountId] = values;
        return this.ownerAssignments[staffAccountId] || [];
      }

      // venueBelongsToOrganisation via assignment
      if (
        sql.includes("from staff_assignments sa") &&
        sql.includes("sa.organisation_id") &&
        sql.includes("sa.venue_id") &&
        !sql.includes("join roles") &&
        values.length === 2 &&
        typeof values[0] === "string"
      ) {
        const [organisationId, venueId] = values;
        return this.orgVenueLinks.has(`${organisationId}:${venueId}`) ? [{ "?column?": 1 }] : [];
      }

      // venue active / organisation_id on venues
      if (sql.includes("from venues v") && sql.includes("v.id")) {
        const venueId = values[0];
        const v = this.venues.get(venueId);
        if (!v || v.deleted_at) return [];
        if (sql.includes("organisation_id") && values.length >= 2) {
          // tagged order: venueId then organisationId in venueBelongsToOrganisation secondary query
          // SQL: WHERE v.id = ${venueId} AND v.organisation_id = ${organisationId}
          const orgId = values[1];
          if (orgId && v.organisation_id !== orgId) return [];
        }
        return [{ id: v.id }];
      }

      // Default first personal venue assignment
      if (
        sql.includes("from staff_assignments sa") &&
        sql.includes("sa.venue_id is not null") &&
        sql.includes("join roles r")
      ) {
        const [staffAccountId] = values;
        if (this.inactiveOnlyStaff === staffAccountId) return [];
        return this.defaultVenueAssignments[staffAccountId] || [];
      }

      // Org-level venue_id IS NULL
      if (sql.includes("sa.venue_id is null")) {
        return [];
      }

      // role_permissions
      if (sql.includes("from role_permissions rp")) {
        const [roleId] = values;
        return this.rolePermissions[roleId] || [];
      }

      // full permissions catalog (owner fallback)
      if (sql.includes("from permissions") && sql.includes("order by key")) {
        return [{ key: "roles.manage" }, { key: "venue.read" }];
      }

      // overrides
      if (sql.includes("staff_permission_overrides")) {
        return [];
      }

      return [];
    },
  };
}

describe("parseRequestedVenueId", () => {
  it("treats null/empty as absent", () => {
    assert.equal(parseRequestedVenueId(null).kind, "absent");
    assert.equal(parseRequestedVenueId("").kind, "absent");
    assert.equal(parseRequestedVenueId("  ").kind, "absent");
  });

  it("rejects malformed ids", () => {
    assert.equal(parseRequestedVenueId("abc").kind, "invalid");
    assert.equal(parseRequestedVenueId("0").kind, "invalid");
    assert.equal(parseRequestedVenueId("-1").kind, "invalid");
    assert.equal(parseRequestedVenueId("10.5").kind, "invalid");
  });

  it("accepts positive integers", () => {
    assert.deepEqual(parseRequestedVenueId("10"), { kind: "valid", venueId: 10 });
    assert.deepEqual(parseRequestedVenueId(20), { kind: "valid", venueId: 20 });
  });
});

describe("resolveVenueAccess — P0 x-venue-id authorization", () => {
  let state;
  let db;

  beforeEach(() => {
    invalidateVenueAccessCache();
    state = defaultState();
    db = createFakeDb(state);
  });

  it("allows staff to access their assigned venue", async () => {
    const access = await resolveVenueAccess(STAFF_ID, null, 10, { db });
    assert.ok(access);
    assert.equal(access.venueId, 10);
    assert.equal(access.organisationId, ORG_A);
    assert.equal(normalize(access.role), "staff");
    assert.ok(hasPermission(access, "bookings.read"));
    assert.ok(!hasPermission(access, "roles.manage"));
  });

  it("denies staff access to an unassigned venue in the same org", async () => {
    const access = await resolveVenueAccess(STAFF_ID, null, 20, { db });
    assert.equal(access, null);
  });

  it("denies manager access to an unassigned venue", async () => {
    const access = await resolveVenueAccess(MANAGER_ID, null, 20, { db });
    assert.equal(access, null);
  });

  it("allows owner to access another venue in their organisation without a personal assignment", async () => {
    // Owner has assignment on 10 only; venue 20 is linked to ORG_A
    const access = await resolveVenueAccess(OWNER_ID, null, 20, { db });
    assert.ok(access);
    assert.equal(access.venueId, 20);
    assert.equal(access.organisationId, ORG_A);
    assert.equal(normalize(access.role), "owner");
    assert.equal(access.roleId, ROLE_OWNER);
    assert.ok(hasPermission(access, "roles.manage"));
  });

  it("denies cross-organisation venue access even for owners", async () => {
    const access = await resolveVenueAccess(OWNER_ID, null, 99, { db });
    assert.equal(access, null);
  });

  it("ignores inactive or ended assignments for explicit venue", async () => {
    // No active assignment rows returned for venue 10 for this staff
    const endedStaff = "staff-ended";
    state.defaultVenueAssignments[endedStaff] = [];
    state.ownerAssignments[endedStaff] = [];
    const access = await resolveVenueAccess(endedStaff, null, 10, { db });
    assert.equal(access, null);
  });

  it("uses default assigned venue when header is missing", async () => {
    const access = await resolveVenueAccess(STAFF_ID, null, null, { db });
    assert.ok(access);
    assert.equal(access.venueId, 10);
    assert.equal(normalize(access.role), "staff");
  });

  it("denies malformed venue headers without falling back to default venue", async () => {
    const access = await resolveVenueAccess(STAFF_ID, null, "abc", { db });
    assert.equal(access, null);
    const zero = await resolveVenueAccess(STAFF_ID, null, "0", { db });
    assert.equal(zero, null);
  });

  it("binds permission checks to the resolved venue role", async () => {
    const staffAccess = await resolveVenueAccess(STAFF_ID, null, 10, { db });
    const ownerAccess = await resolveVenueAccess(OWNER_ID, null, 20, { db });
    assert.ok(hasPermission(staffAccess, "bookings.create"));
    assert.ok(!hasPermission(staffAccess, "staff.invite"));
    assert.ok(hasPermission(ownerAccess, "staff.invite"));
    assert.ok(hasPermission(ownerAccess, "roles.manage"));
  });

  it("does not elevate staff using another assignment role when venue exists", async () => {
    // Staff has default assignment on 10; requesting 20 must not become staff@20
    const explicit = await resolveExplicitVenueContext(db, STAFF_ID, 20);
    assert.equal(explicit, null);
  });

  it("reads permissions from the database on the next request after a role key is revoked", async () => {
    const first = await resolveVenueAccess(STAFF_ID, null, 10, { db });
    assert.ok(hasPermission(first, "bookings.create"));
    state.rolePermissions[ROLE_STAFF] = [{ key: "bookings.read" }];
    const second = await resolveVenueAccess(STAFF_ID, null, 10, { db });
    assert.equal(hasPermission(second, "bookings.create"), false);
    assert.ok(hasPermission(second, "bookings.read"));
  });

  it("denies unknown permission keys", async () => {
    const access = await resolveVenueAccess(STAFF_ID, null, 10, { db });
    assert.equal(hasPermission(access, "not.a.real.permission"), false);
  });
});

describe("venueBelongsToOrganisation", () => {
  it("returns true when an assignment links org and venue", async () => {
    const state = defaultState();
    const db = createFakeDb(state);
    assert.equal(await venueBelongsToOrganisation(db, ORG_A, 20), true);
    assert.equal(await venueBelongsToOrganisation(db, ORG_A, 99), false);
  });
});

function normalize(role) {
  return String(role || "").trim().toLowerCase();
}

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const dir = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(dir, name), "utf8");

describe("Phase 3 authorization contracts", () => {
  it("does not read accessCache on the resolveVenueAccess path", () => {
    const src = readFileSync(join(dir, "../services/venue-access.service.js"), "utf8");
    assert.equal(src.includes("accessCache.get("), false);
    assert.equal(src.includes("accessCache.set("), false);
  });

  it("fails closed when staff_accounts lookup throws", () => {
    const src = readFileSync(join(dir, "../../middleware/venue-auth.middleware.js"), "utf8");
    assert.match(
      src,
      /return res\.status\(503\)\.json\(\{ error: "Unable to verify staff status" \}\)/,
    );
    assert.match(src, /void reconcileInactiveFirebase\(/);
  });

  it("consumes the pending invite in the same statement as assignment insert", () => {
    const src = readFileSync(join(dir, "../services/venue-invites.service.js"), "utf8");
    assert.match(src, /WITH taken AS \(/);
    assert.match(src, /INSERT INTO staff_assignments/);
    assert.match(src, /FROM taken/);
  });

  it("GET /roles exposes myPermissions from req.venueAccess", () => {
    const src = readFileSync(join(dir, "../controllers/venue-roles.controller.js"), "utf8");
    assert.match(src, /myPermissions: req\.venueAccess\.permissions/);
  });
});

describe("list vs detail requirePermission contracts", () => {
  it("equipment list and detail require equipment.read; writes require equipment.manage", () => {
    const src = read("venue-equipment.routes.js");
    assert.match(src, /router\.get\("\/", requirePermission\("equipment\.read"\)/);
    assert.match(src, /router\.get\("\/:id", requirePermission\("equipment\.read"\)/);
    assert.match(src, /router\.post\("\/", requirePermission\("equipment\.manage"\)/);
    assert.match(src, /router\.patch\("\/:id", requirePermission\("equipment\.manage"\)/);
  });

  it("bookings list and detail require bookings.read", () => {
    const src = read("venue-bookings.routes.js");
    assert.match(src, /router\.get\("\/", requirePermission\("bookings\.read"\)/);
    assert.match(src, /router\.get\("\/:id", requirePermission\("bookings\.read"\)/);
  });

  it("customers list and history require customers.read", () => {
    const src = read("venue-customers.routes.js");
    assert.match(src, /router\.get\("\/", requirePermission\("customers\.read"\)/);
    assert.match(src, /router\.get\("\/:id\/history", requirePermission\("customers\.read"\)/);
  });

  it("invoice list and detail retain invoices.read authorization", () => {
    const src = read("venue-invoices.routes.js");
    assert.match(src, /router\.get\("\/", requirePermission\("invoices\.read"\)/);
    assert.match(src, /router\.get\("\/:id", requirePermission\("invoices\.read"\)/);
  });
});

describe("documented multi-permission OR contracts", () => {
  it("preserves calendar, dashboard, pricing, reviews, and invite read alternatives", () => {
    assert.match(
      read("venue-calendar.routes.js"),
      /requirePermission\("bookings\.read", "facilities\.read"\)/,
    );
    assert.match(
      read("venue-dashboard.routes.js"),
      /requirePermission\("reports\.read", "bookings\.read"\)/,
    );
    assert.match(
      read("venue-pricing.routes.js"),
      /requirePermission\("pricing\.manage", "venue\.read"\)/,
    );
    assert.match(
      read("venue-reviews.routes.js"),
      /requirePermission\("venue\.read", "reports\.read"\)/,
    );
    assert.match(
      read("venue-invites.routes.js"),
      /requirePermission\("staff\.invite", "staff\.read"\)/,
    );
  });

  it("preserves the current staff and role administration alternatives", () => {
    const src = read("venue-staff.routes.js");
    assert.match(src, /requirePermission\("staff\.read", "staff\.invite"\)/);
    assert.match(src, /requirePermission\("staff\.read", "roles\.manage", "staff\.invite"\)/);
    assert.match(src, /requirePermission\("roles\.manage", "staff\.invite"\)/);
    assert.match(src, /requirePermission\("roles\.manage", "staff\.manage"\)/);
    assert.match(src, /requirePermission\("roles\.manage", "staff\.manage", "staff\.invite"\)/);
    assert.match(src, /requirePermission\("staff\.manage", "staff\.invite", "roles\.manage"\)/);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSION_LABELS,
  labelForPermission,
  groupPermissionsForEmail,
} from "./venue-permission-labels.js";

describe("venue-permission-labels", () => {
  it("labels known keys", () => {
    assert.equal(labelForPermission("bookings.create"), "Create Bookings");
    assert.equal(
      labelForPermission("roles.manage"),
      "Manage Staff Roles & Permissions",
    );
  });

  it("covers the full 47-key catalogue", () => {
    assert.equal(Object.keys(PERMISSION_LABELS).length, 47);
  });

  it("groups permissions by module", () => {
    const sections = groupPermissionsForEmail([
      "bookings.create",
      "payments.read",
      "staff.invite",
    ]);
    assert.ok(sections.some((s) => s.module === "Operate"));
    assert.ok(sections.some((s) => s.module === "Money"));
    assert.ok(sections.some((s) => s.module === "Operations"));
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  labelForPermission,
  groupPermissionsForEmail,
} from "./venue-permission-labels.js";

describe("venue-permission-labels", () => {
  it("labels known keys", () => {
    assert.equal(labelForPermission("bookings.create"), "Create bookings");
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

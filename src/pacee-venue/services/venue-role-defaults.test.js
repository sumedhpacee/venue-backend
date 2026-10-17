import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_ESSENTIAL_KEYS,
  MANAGER_DEFAULT_KEYS,
  STAFF_DEFAULT_KEYS,
  FINANCE_DEFAULT_KEYS,
  defaultKeysForRole,
  diffAgainstDefaults,
  assertOwnerEssentials,
  setsEqual,
} from "./venue-role-defaults.js";

describe("venue-role-defaults", () => {
  it("manager defaults never include roles.manage or staff.manage", () => {
    assert.ok(!MANAGER_DEFAULT_KEYS.includes("roles.manage"));
    assert.ok(!MANAGER_DEFAULT_KEYS.includes("staff.manage"));
    assert.ok(!MANAGER_DEFAULT_KEYS.includes("org.update"));
  });

  it("finance defaults are money-focused and exclude elevation keys", () => {
    for (const k of ["roles.manage", "staff.invite", "staff.manage", "venue.update"]) {
      assert.ok(!FINANCE_DEFAULT_KEYS.includes(k), k);
    }
    assert.ok(FINANCE_DEFAULT_KEYS.includes("payments.read"));
    assert.ok(FINANCE_DEFAULT_KEYS.includes("invoices.write"));
  });

  it("staff defaults exclude roles.manage", () => {
    assert.ok(!STAFF_DEFAULT_KEYS.includes("roles.manage"));
  });

  it("diffAgainstDefaults previews restore changes", () => {
    const effective = MANAGER_DEFAULT_KEYS.filter((k) => k !== "audit.read").concat([
      "roles.manage",
    ]);
    const { willAdd, willRemove } = diffAgainstDefaults("manager", effective);
    assert.ok(willAdd.includes("audit.read"));
    assert.ok(willRemove.includes("roles.manage"));
  });

  it("assertOwnerEssentials rejects stripping roles.manage", () => {
    assert.throws(
      () =>
        assertOwnerEssentials(
          "owner",
          OWNER_ESSENTIAL_KEYS.filter((k) => k !== "roles.manage"),
        ),
      (err) => err.status === 400,
    );
  });

  it("assertOwnerEssentials allows full essentials", () => {
    assert.doesNotThrow(() =>
      assertOwnerEssentials("owner", [...OWNER_ESSENTIAL_KEYS, "bookings.read"]),
    );
  });

  it("owner defaults equal full catalog", () => {
    const catalog = ["a.read", "b.write", "roles.manage"];
    assert.ok(setsEqual(defaultKeysForRole("owner", catalog), catalog));
  });
});

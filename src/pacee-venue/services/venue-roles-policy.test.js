import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertOwnerEssentials,
  OWNER_ESSENTIAL_KEYS,
  MANAGER_DEFAULT_KEYS,
  FINANCE_DEFAULT_KEYS,
  diffAgainstDefaults,
} from "./venue-role-defaults.js";

describe("role permission policy (acceptance)", () => {
  it("rejects owner PATCH that removes essential administer keys", () => {
    const stripped = OWNER_ESSENTIAL_KEYS.filter((k) => k !== "roles.manage");
    assert.throws(() => assertOwnerEssentials("owner", stripped), (err) => {
      assert.equal(err.status, 400);
      assert.match(err.message, /essential permissions/);
      return true;
    });
  });

  it("rejects empty owner permission set", () => {
    assert.throws(() => assertOwnerEssentials("owner", []), (err) => err.status === 400);
  });

  it("manager defaults cannot elevate via roles.manage", () => {
    assert.equal(MANAGER_DEFAULT_KEYS.includes("roles.manage"), false);
  });

  it("finance defaults cannot invite staff or manage roles", () => {
    assert.equal(FINANCE_DEFAULT_KEYS.includes("staff.invite"), false);
    assert.equal(FINANCE_DEFAULT_KEYS.includes("roles.manage"), false);
  });

  it("restore preview is non-destructive (diff only)", () => {
    const current = ["org.read", "roles.manage"];
    const preview = diffAgainstDefaults("finance", current);
    assert.ok(preview.willRemove.includes("roles.manage"));
    assert.ok(preview.willAdd.includes("payments.read"));
    // Diff does not mutate input
    assert.deepEqual(current, ["org.read", "roles.manage"]);
  });
});

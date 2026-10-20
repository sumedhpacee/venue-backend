import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assertActorCanAssignRole,
  assertCustomRoleCreateAllowed,
} from "./venue-rbac-guards.js";

describe("assertActorCanAssignRole", () => {
  it("allows owner to assign manager", () => {
    assert.doesNotThrow(() =>
      assertActorCanAssignRole({ actorRoleName: "owner", targetRoleName: "manager" }),
    );
  });

  it("allows owner to assign owner", () => {
    assert.doesNotThrow(() =>
      assertActorCanAssignRole({ actorRoleName: "Owner", targetRoleName: "organisation owner" }),
    );
  });

  it("forbids manager from inviting or promoting to manager", () => {
    assert.throws(
      () => assertActorCanAssignRole({ actorRoleName: "manager", targetRoleName: "manager" }),
      (err) => err.status === 403 && /only an organisation owner can assign the manager role/i.test(err.message),
    );
  });

  it("forbids manager from assigning owner", () => {
    assert.throws(
      () => assertActorCanAssignRole({ actorRoleName: "manager", targetRoleName: "owner" }),
      (err) => err.status === 403,
    );
  });

  it("allows manager to assign staff", () => {
    assert.doesNotThrow(() =>
      assertActorCanAssignRole({ actorRoleName: "manager", targetRoleName: "staff" }),
    );
  });
});

describe("assertCustomRoleCreateAllowed", () => {
  it("rejects creating custom roles for every actor", () => {
    assert.throws(
      () => assertCustomRoleCreateAllowed(),
      (err) => err.status === 403 && /custom roles are not allowed/i.test(err.message),
    );
  });
});

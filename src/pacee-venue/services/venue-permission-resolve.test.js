import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeEffectivePermissions,
  assertOverrideWritePolicy,
  overridesAfterRoleChange,
} from "./venue-permission-resolve.js";
import { OWNER_ESSENTIAL_KEYS } from "./venue-role-defaults.js";

describe("computeEffectivePermissions", () => {
  it("applies grants and denies over role baseline", () => {
    const effective = computeEffectivePermissions({
      roleKeys: ["bookings.read", "payments.read"],
      grants: ["reports.read"],
      denies: ["payments.read"],
      roleName: "staff",
    });
    assert.deepEqual(effective, ["bookings.read", "reports.read"]);
  });

  it("re-applies owner essentials after denies", () => {
    const effective = computeEffectivePermissions({
      roleKeys: [...OWNER_ESSENTIAL_KEYS, "bookings.read"],
      grants: [],
      denies: ["roles.manage", "bookings.read"],
      roleName: "owner",
    });
    assert.ok(effective.includes("roles.manage"));
    assert.ok(!effective.includes("bookings.read"));
  });
});

describe("assertOverrideWritePolicy", () => {
  const base = {
    actorStaffAccountId: "actor",
    targetStaffAccountId: "target",
    targetInScope: true,
    targetRoleName: "staff",
    targetRolePermissions: ["bookings.read", "payments.read", "reports.read"],
  };

  it("allows manager to deny a key they do not personally possess", () => {
    const result = assertOverrideWritePolicy({
      ...base,
      actorPermissions: ["staff.invite", "staff.read", "venue.read"],
      actorHasRolesManage: false,
      actorHasStaffInvite: true,
      grants: [],
      denies: ["payments.read"],
    });
    assert.equal(result.mode, "manager");
    assert.deepEqual(result.denies, ["payments.read"]);
  });

  it("rejects manager grant with 403 (no DB write should follow)", () => {
    assert.throws(
      () =>
        assertOverrideWritePolicy({
          ...base,
          actorPermissions: ["staff.invite", "payments.read"],
          actorHasRolesManage: false,
          actorHasStaffInvite: true,
          grants: ["payments.read"],
          denies: [],
        }),
      (err) => err.status === 403 && /cannot grant/i.test(err.message),
    );
  });

  it("rejects owner grant exceeding actor ceiling", () => {
    assert.throws(
      () =>
        assertOverrideWritePolicy({
          ...base,
          actorPermissions: ["roles.manage", "staff.read", "bookings.read"],
          actorHasRolesManage: true,
          actorHasStaffInvite: true,
          grants: ["payments.refund"],
          denies: [],
        }),
      (err) => err.status === 403 && /do not have/i.test(err.message),
    );
  });

  it("rejects owner grant of roles.manage via override", () => {
    assert.throws(
      () =>
        assertOverrideWritePolicy({
          ...base,
          actorPermissions: ["roles.manage", "staff.read"],
          actorHasRolesManage: true,
          actorHasStaffInvite: true,
          grants: ["roles.manage"],
          denies: [],
        }),
      (err) => err.status === 403 && /roles\.manage/i.test(err.message),
    );
  });

  it("rejects self-modification", () => {
    assert.throws(
      () =>
        assertOverrideWritePolicy({
          ...base,
          actorStaffAccountId: "same",
          targetStaffAccountId: "same",
          actorPermissions: ["roles.manage"],
          actorHasRolesManage: true,
          actorHasStaffInvite: true,
          grants: [],
          denies: ["bookings.read"],
        }),
      (err) => err.status === 403,
    );
  });

  it("rejects out-of-scope target", () => {
    assert.throws(
      () =>
        assertOverrideWritePolicy({
          ...base,
          targetInScope: false,
          actorHasRolesManage: true,
          actorHasStaffInvite: true,
          actorPermissions: ["roles.manage"],
          grants: [],
          denies: [],
        }),
      (err) => err.status === 404,
    );
  });
});

describe("overridesAfterRoleChange", () => {
  it("clears all grants and denies", () => {
    assert.deepEqual(overridesAfterRoleChange(), { grants: [], denies: [] });
  });
});

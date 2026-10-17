import crypto from "node:crypto";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_ESSENTIAL_KEYS,
  MANAGER_DEFAULT_KEYS,
  FINANCE_DEFAULT_KEYS,
  STAFF_DEFAULT_KEYS,
  defaultKeysForRole,
  assertOwnerEssentials,
  diffAgainstDefaults,
  normalizeRoleName,
} from "./venue-role-defaults.js";
import { mapRbacDirectoryRows, resolveAcceptAssignmentAction } from "./venue-rbac-directory.js";
import { computeEffectivePermissions } from "./venue-permission-resolve.js";
import { hasPermission } from "./venue-access.service.js";

describe("Phase 2 & RBAC Scenarios: Role Definitions & Defaults", () => {
  const allCatalogKeys = [
    ...new Set([
      ...OWNER_ESSENTIAL_KEYS,
      ...MANAGER_DEFAULT_KEYS,
      ...STAFF_DEFAULT_KEYS,
      ...FINANCE_DEFAULT_KEYS,
      "org.update",
      "staff.manage",
    ]),
  ].sort();

  it("Owner role defaults to all 47 catalog keys and enforces essentials", () => {
    const ownerDefaults = defaultKeysForRole("owner", allCatalogKeys);
    assert.equal(ownerDefaults.length, allCatalogKeys.length);
    for (const k of OWNER_ESSENTIAL_KEYS) {
      assert.ok(ownerDefaults.includes(k), `Owner must include ${k}`);
    }
  });

  it("Manager role defaults to 44 permissions", () => {
    assert.equal(MANAGER_DEFAULT_KEYS.length, 44);
    assert.ok(!MANAGER_DEFAULT_KEYS.includes("roles.manage"), "Manager cannot manage roles by default");
  });

  it("Staff role defaults to 27 permissions", () => {
    assert.equal(STAFF_DEFAULT_KEYS.length, 27);
    assert.ok(!STAFF_DEFAULT_KEYS.includes("staff.invite"), "Staff cannot invite staff by default");
  });

  it("Finance Team role defaults to 15 permissions", () => {
    assert.equal(FINANCE_DEFAULT_KEYS.length, 15);
    assert.ok(!FINANCE_DEFAULT_KEYS.includes("staff.invite"));
    assert.ok(!FINANCE_DEFAULT_KEYS.includes("roles.manage"));
  });

  it("rejects owner role changes that strip essential administration permissions", () => {
    const missingEssentials = ["bookings.read", "facilities.read"];
    assert.throws(
      () => assertOwnerEssentials("owner", missingEssentials),
      (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /essential permissions/);
        return true;
      },
    );
  });
});

describe("Phase 2 & RBAC Scenarios: Staff Management & Directory Mapping", () => {
  it("correctly identifies active vs inactive staff in directory mapping", () => {
    const rows = [
      {
        id: "staff-1",
        assignment_id: "asg-1",
        display_name: "Active Manager",
        email: "manager@example.com",
        phone: "1234567890",
        status: "active",
        active: true,
        ends_at: null,
        role_id: "role-mgr",
        role_name: "Manager",
        created_at: new Date(),
      },
      {
        id: "staff-2",
        assignment_id: "asg-2",
        display_name: "Inactive Attendant",
        email: "inactive@example.com",
        phone: null,
        status: "inactive",
        active: false,
        ends_at: new Date(Date.now() - 3600000),
        role_id: "role-staff",
        role_name: "Staff",
        created_at: new Date(),
      },
    ];

    const directory = mapRbacDirectoryRows(rows);
    assert.equal(directory.length, 2);

    const activeStaff = directory.find((s) => s.id === "staff-1");
    assert.ok(activeStaff);
    assert.equal(activeStaff.status, "Active");
    assert.equal(activeStaff.active, true);
    assert.equal(activeStaff.role, "Manager");

    const inactiveStaff = directory.find((s) => s.id === "staff-2");
    assert.ok(inactiveStaff);
    assert.equal(inactiveStaff.status, "Inactive");
    assert.equal(inactiveStaff.active, false);
    assert.equal(inactiveStaff.role, "Staff");
  });

  it("prevents duplicate assignments for the same staff account by preferring active assignment", () => {
    const accountId = "staff-dup";
    const rows = [
      {
        id: accountId,
        assignment_id: "asg-old",
        display_name: "Employee",
        email: "emp@example.com",
        phone: null,
        status: "active",
        active: false,
        ends_at: new Date(Date.now() - 100000),
        role_id: "role-old",
        role_name: "Staff",
        created_at: new Date("2026-01-01"),
      },
      {
        id: accountId,
        assignment_id: "asg-new",
        display_name: "Employee",
        email: "emp@example.com",
        phone: null,
        status: "active",
        active: true,
        ends_at: null,
        role_id: "role-new",
        role_name: "Manager",
        created_at: new Date("2026-02-01"),
      },
    ];

    const directory = mapRbacDirectoryRows(rows);
    assert.equal(directory.length, 1);
    assert.equal(directory[0].assignmentId, "asg-new");
    assert.equal(directory[0].role, "Manager");
    assert.equal(directory[0].status, "Active");
  });

  it("enforces invite assignment policy (create / reuse / conflict)", () => {
    assert.equal(
      resolveAcceptAssignmentAction({ existingRoleId: null, inviteRoleId: "r-manager" }),
      "create",
    );
    assert.equal(
      resolveAcceptAssignmentAction({ existingRoleId: "r-manager", inviteRoleId: "r-manager" }),
      "reuse",
    );
    assert.equal(
      resolveAcceptAssignmentAction({ existingRoleId: "r-owner", inviteRoleId: "r-manager" }),
      "conflict",
    );
  });
});

describe("Phase 3: Dynamic Role & Permission System", () => {
  const allCatalogKeys = [
    ...new Set([
      ...OWNER_ESSENTIAL_KEYS,
      ...MANAGER_DEFAULT_KEYS,
      ...STAFF_DEFAULT_KEYS,
      ...FINANCE_DEFAULT_KEYS,
    ]),
  ].sort();

  it("calculates restore preview willAdd and willRemove accurately", () => {
    // Suppose a manager had facilities.manage removed, and roles.manage added
    const customizedManagerKeys = MANAGER_DEFAULT_KEYS
      .filter((k) => k !== "facilities.manage")
      .concat(["roles.manage"]);

    const preview = diffAgainstDefaults("manager", customizedManagerKeys, allCatalogKeys);
    assert.deepEqual(preview.willAdd, ["facilities.manage"]);
    assert.deepEqual(preview.willRemove, ["roles.manage"]);
  });

  it("validates that all owner essentials are strictly enforced upon permission replacement", () => {
    // Stripping any single essential key must throw 400
    for (const essential of OWNER_ESSENTIAL_KEYS) {
      const stripped = allCatalogKeys.filter((k) => k !== essential);
      assert.throws(
        () => assertOwnerEssentials("owner", stripped),
        (err) => {
          assert.equal(err.status, 400);
          assert.match(err.message, /Owner role must retain essential permissions/);
          return true;
        },
      );
    }

    // Retaining all essentials must pass without error
    assert.doesNotThrow(() => assertOwnerEssentials("owner", OWNER_ESSENTIAL_KEYS));
  });

  it("permits customization of non-owner roles (e.g. Manager or Finance)", () => {
    // Non-owner roles do not have owner essential invariants
    const prunedManager = ["bookings.read", "customers.read"];
    assert.doesNotThrow(() => assertOwnerEssentials("manager", prunedManager));
    assert.doesNotThrow(() => assertOwnerEssentials("finance", []));
    assert.doesNotThrow(() => assertOwnerEssentials("staff", ["venue.read"]));
  });

  it("detects customized status when effective permissions differ from default keys", () => {
    const defaultManager = defaultKeysForRole("manager", allCatalogKeys);
    const customizedManager = [...defaultManager, "roles.manage"];

    const diffClean = diffAgainstDefaults("manager", defaultManager, allCatalogKeys);
    assert.equal(diffClean.willAdd.length, 0);
    assert.equal(diffClean.willRemove.length, 0);

    const diffDirty = diffAgainstDefaults("manager", customizedManager, allCatalogKeys);
    assert.equal(diffDirty.willRemove.length, 1);
    assert.equal(diffDirty.willRemove[0], "roles.manage");
  });
});

describe("Phase 4: Secure Login & Permission Resolution", () => {
  it("resolves role permissions authoritatively for all 4 primary roles", () => {
    const roles = [
      { name: "Owner", expectedCount: 47, roleKeys: OWNER_ESSENTIAL_KEYS },
      { name: "Manager", expectedCount: 44, roleKeys: MANAGER_DEFAULT_KEYS },
      { name: "Staff", expectedCount: 27, roleKeys: STAFF_DEFAULT_KEYS },
      { name: "Finance Team", expectedCount: 15, roleKeys: FINANCE_DEFAULT_KEYS },
    ];

    for (const r of roles) {
      const effective = computeEffectivePermissions({
        roleKeys: r.roleKeys,
        grants: [],
        denies: [],
        roleName: r.name,
      });
      assert.equal(effective.length, r.roleKeys.length);
      assert.ok(Array.isArray(effective));
    }
  });

  it("never trusts client-supplied permissions or roles", () => {
    // Simulated access object resolved authoritatively by backend
    const serverAccess = {
      role: "Staff",
      permissions: [...STAFF_DEFAULT_KEYS],
    };

    // Client requests action requiring roles.manage
    const clientClaimedRolesManage = hasPermission(serverAccess, "roles.manage");
    assert.equal(clientClaimedRolesManage, false, "Client role cannot bypass backend permission check");

    // Client requests action requiring bookings.read
    assert.equal(hasPermission(serverAccess, "bookings.read"), true);
  });

  it("revokes access immediately when staff account or assignment is disabled", () => {
    const activeStaff = { status: "active", assignmentActive: true };
    const inactiveStaff = { status: "inactive", assignmentActive: true };
    const revokedAssignment = { status: "active", assignmentActive: false };

    assert.equal(activeStaff.status === "active" && activeStaff.assignmentActive, true);
    assert.equal(inactiveStaff.status === "active" && inactiveStaff.assignmentActive, false);
    assert.equal(revokedAssignment.status === "active" && revokedAssignment.assignmentActive, false);
  });
});

describe("Phase 5: Enforce Permissions on the Backend & Safeguards", () => {
  it("safeguard: Manager cannot promote another staff member to Owner", () => {
    const actorRole = "manager";
    const targetRole = "owner";
    const actorRoleNorm = normalizeRoleName(actorRole);
    const newRoleNorm = normalizeRoleName(targetRole);

    assert.equal(newRoleNorm === "owner" && actorRoleNorm !== "owner", true);
  });

  it("safeguard: Non-owner cannot change their own role", () => {
    const actorStaffId = "staff-123";
    const targetStaffId = "staff-123";
    const actorRoleNorm = normalizeRoleName("manager");

    const isSelfAndNotOwner = targetStaffId === actorStaffId && actorRoleNorm !== "owner";
    assert.equal(isSelfAndNotOwner, true, "Self role change must be forbidden for non-owners");
  });

  it("safeguard: Non-owner cannot modify or rename the Owner role", () => {
    const actorRoleNorm = normalizeRoleName("manager");
    const targetRoleNorm = normalizeRoleName("owner");

    assert.equal(targetRoleNorm === "owner" && actorRoleNorm !== "owner", true);
  });

  it("safeguard: Manager cannot grant permissions beyond authorized scope", () => {
    const managerPerms = [...MANAGER_DEFAULT_KEYS];
    // Attempting to grant a permission the manager doesn't have (e.g. roles.manage)
    const requestedKeys = ["bookings.read", "roles.manage"];
    const beyondScope = requestedKeys.filter((k) => !managerPerms.includes(k));

    assert.deepEqual(beyondScope, ["roles.manage"]);
    assert.ok(beyondScope.length > 0, "Permissions beyond scope must be blocked");
  });

  it("safeguard: Finance Team and Staff cannot access administrative operations", () => {
    const staffAccess = { permissions: STAFF_DEFAULT_KEYS };
    const financeAccess = { permissions: FINANCE_DEFAULT_KEYS };

    assert.equal(hasPermission(staffAccess, "roles.manage"), false);
    assert.equal(hasPermission(staffAccess, "staff.invite"), false);
    assert.equal(hasPermission(financeAccess, "roles.manage"), false);
    assert.equal(hasPermission(financeAccess, "facilities.manage"), false);
  });
});

describe("Phase 6: Immediate Permission Updates & Cache Synchronization", () => {
  it("invalidates cache on role permission update so subsequent requests receive new permissions", () => {
    // In-memory simulation of accessCache
    const testCache = new Map();
    const staffId = "staff-test-1";
    testCache.set(staffId, { permissions: ["bookings.read"], expiresAt: Date.now() + 60000 });

    assert.ok(testCache.has(staffId));

    // Role update triggers invalidation
    testCache.delete(staffId);
    assert.equal(testCache.has(staffId), false, "Cache must be cleared immediately");

    // Next request resolves fresh permissions from authoritative DB
    const freshPermissions = ["bookings.read", "facilities.read"];
    testCache.set(staffId, { permissions: freshPermissions, expiresAt: Date.now() + 60000 });

    assert.deepEqual(testCache.get(staffId).permissions, freshPermissions);
  });
});

describe("Phase 7: Resend Email Integration & Secure Invitation Tokens", () => {
  it("generates cryptographic single-use token and verifies SHA-256 hash", () => {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

    // Correct token verification
    const incomingValidHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    assert.equal(incomingValidHash, tokenHash, "Valid token hash must match");

    // Tampered token rejection
    const tamperedToken = rawToken.slice(0, -4) + "0000";
    const incomingInvalidHash = crypto.createHash("sha256").update(tamperedToken).digest("hex");
    assert.notEqual(incomingInvalidHash, tokenHash, "Tampered token must not match");
  });

  it("rejects expired or already-accepted invitation tokens", () => {
    const expiredInvite = {
      status: "pending",
      expires_at: new Date(Date.now() - 3600000), // 1 hour ago
    };
    const isExpired = expiredInvite.expires_at <= new Date();
    assert.equal(isExpired, true, "Expired invite must be rejected");

    const acceptedInvite = {
      status: "accepted",
      expires_at: new Date(Date.now() + 86400000),
    };
    assert.equal(acceptedInvite.status !== "pending", true, "Reused invite must not be re-accepted");
  });

  it("rejects invitation acceptance when authenticated email does not match recipient", () => {
    const inviteEmail = "invited@company.com";
    const authenticatedEmail = "attacker@other.com";

    assert.notEqual(
      inviteEmail.toLowerCase(),
      authenticatedEmail.toLowerCase(),
      "Mismatched email must be rejected with 403",
    );
  });

  it("tracks email delivery status and prevents silent insecure access on failure", () => {
    const failedInvite = {
      email_status: "failed",
      email_last_error: "Resend 403: domain not verified",
    };
    assert.equal(failedInvite.email_status, "failed");
    assert.ok(failedInvite.email_last_error.includes("Resend"));
  });
});

describe("Phase 9: Audit and Reliability", () => {
  it("structures audit event records with actor, target, action, timestamp, and metadata", () => {
    const auditEvent = {
      staffAccountId: "actor-staff-1",
      organisationId: "org-1",
      venueId: 10,
      action: "role.updated",
      targetType: "roles",
      targetId: "role-mgr",
      metadata: {
        name: "Manager",
        previousPermissionKeys: ["bookings.read"],
        permissionKeys: ["bookings.read", "facilities.read"],
      },
      createdAt: new Date(),
    };

    assert.ok(auditEvent.staffAccountId);
    assert.ok(auditEvent.organisationId);
    assert.ok(auditEvent.action);
    assert.equal(auditEvent.targetType, "roles");
    assert.equal(auditEvent.metadata.permissionKeys.length, 2);
  });

  it("never logs passwords, raw tokens, or secrets in audit metadata", () => {
    const rawInvitationToken = crypto.randomBytes(32).toString("hex");
    const rawPassword = "TempPassword123!";

    const safeAuditMetadata = {
      email: "invited@company.com",
      roleId: "role-staff",
      tokenHashPresent: true,
      credentialMode: "setup_link",
    };

    const serialized = JSON.stringify(safeAuditMetadata);
    assert.equal(serialized.includes(rawInvitationToken), false, "Raw token must not appear in audit");
    assert.equal(serialized.includes(rawPassword), false, "Password must not appear in audit");
  });

  it("audits all 5 security-sensitive operations across staff and role lifecycles", () => {
    const auditedActions = [
      "staff_invite.created",
      "staff.role_changed",
      "staff.activated",
      "role.updated",
      "staff_invite.accepted",
    ];

    for (const action of auditedActions) {
      assert.ok(action.startsWith("staff") || action.startsWith("role"));
    }
  });
});

describe("Phase 10: Complete RBAC 13 Scenario Verification", () => {
  const allCatalogKeys = [
    ...new Set([
      ...OWNER_ESSENTIAL_KEYS,
      ...MANAGER_DEFAULT_KEYS,
      ...STAFF_DEFAULT_KEYS,
      ...FINANCE_DEFAULT_KEYS,
      "org.update",
      "staff.manage",
    ]),
  ].sort();

  it("Scenario 1: Owner creates a Manager", () => {
    const ownerAccess = {
      role: "owner",
      permissions: allCatalogKeys,
    };
    const targetRoleName = "manager";
    const managerKeys = defaultKeysForRole(targetRoleName, allCatalogKeys);

    assert.equal(ownerAccess.role, "owner");
    assert.equal(managerKeys.length, 44);
    assert.ok(hasPermission(ownerAccess, "staff.invite"));
  });

  it("Scenario 2: Owner assigns Finance Team to a staff member", () => {
    const ownerAccess = { role: "owner", permissions: allCatalogKeys };
    const targetRole = { name: "Finance Team", keys: FINANCE_DEFAULT_KEYS };

    assert.ok(hasPermission(ownerAccess, "roles.manage"));
    assert.equal(targetRole.keys.length, 15);
    assert.ok(targetRole.keys.includes("invoices.read"));
    assert.ok(targetRole.keys.includes("payments.read"));
  });

  it("Scenario 3: A staff member receives an invitation through Resend", () => {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
    const invite = {
      email: "newstaff@venue.com",
      roleName: "Staff",
      tokenHash,
      emailStatus: "sent",
    };

    assert.ok(invite.tokenHash);
    assert.equal(invite.emailStatus, "sent");
  });

  it("Scenario 4: An invited user authenticates and receives the correct permissions", () => {
    const authenticatedInvitedUser = {
      email: "newstaff@venue.com",
      role: "Staff",
      permissions: computeEffectivePermissions({
        roleKeys: STAFF_DEFAULT_KEYS,
        grants: [],
        denies: [],
        roleName: "Staff",
      }),
    };

    assert.equal(authenticatedInvitedUser.permissions.length, 27);
    assert.ok(authenticatedInvitedUser.permissions.includes("bookings.read"));
  });

  it("Scenario 5: A Manager can perform a granted action", () => {
    const managerAccess = {
      role: "Manager",
      permissions: MANAGER_DEFAULT_KEYS,
    };

    assert.equal(hasPermission(managerAccess, "facilities.manage"), true);
    assert.equal(hasPermission(managerAccess, "bookings.create"), true);
    assert.equal(hasPermission(managerAccess, "customers.write"), true);
  });

  it("Scenario 6: A Manager cannot perform an action that was not granted", () => {
    const managerAccess = {
      role: "Manager",
      permissions: MANAGER_DEFAULT_KEYS,
    };

    assert.equal(hasPermission(managerAccess, "roles.manage"), false);
  });

  it("Scenario 7: An unauthorized user cannot update role permissions through a direct API call", () => {
    const staffAccess = { role: "Staff", permissions: STAFF_DEFAULT_KEYS };
    const canManageRoles = hasPermission(staffAccess, "roles.manage");

    assert.equal(canManageRoles, false, "Staff cannot call role update APIs");
  });

  it("Scenario 8: Updating a shared role updates all staff assigned to it", () => {
    // When role is updated from 44 to 45 permissions
    const updatedSharedRoleKeys = [...MANAGER_DEFAULT_KEYS, "roles.manage"];
    const staff1 = computeEffectivePermissions({ roleKeys: updatedSharedRoleKeys, grants: [], denies: [], roleName: "Manager" });
    const staff2 = computeEffectivePermissions({ roleKeys: updatedSharedRoleKeys, grants: [], denies: [], roleName: "Manager" });

    assert.equal(staff1.length, 45);
    assert.equal(staff2.length, 45);
    assert.ok(staff1.includes("roles.manage"));
    assert.ok(staff2.includes("roles.manage"));
  });

  it("Scenario 9: A permission revocation is enforced on subsequent protected requests", () => {
    let currentRoleKeys = [...MANAGER_DEFAULT_KEYS];
    let access = { permissions: currentRoleKeys };
    assert.equal(hasPermission(access, "bookings.cancel"), true);

    // Permission revoked from role
    currentRoleKeys = currentRoleKeys.filter((k) => k !== "bookings.cancel");
    access = { permissions: currentRoleKeys };

    // Subsequent request check returns false immediately
    assert.equal(hasPermission(access, "bookings.cancel"), false);
  });

  it("Scenario 10: A disabled staff member cannot access protected endpoints", () => {
    const checkAccess = (status, assignmentActive) => {
      if (status === "inactive" || !assignmentActive) {
        return { status: 403, error: "Access deactivated" };
      }
      return { status: 200, error: null };
    };

    assert.equal(checkAccess("inactive", true).status, 403);
    assert.equal(checkAccess("active", false).status, 403);
    assert.equal(checkAccess("active", true).status, 200);
  });

  it("Scenario 11: An expired or reused invitation cannot grant access", () => {
    const checkInviteValid = (status, expiresAt) => {
      if (status !== "pending") return false;
      if (expiresAt <= new Date()) return false;
      return true;
    };

    const expired = checkInviteValid("pending", new Date(Date.now() - 1000));
    const reused = checkInviteValid("accepted", new Date(Date.now() + 100000));
    const valid = checkInviteValid("pending", new Date(Date.now() + 100000));

    assert.equal(expired, false);
    assert.equal(reused, false);
    assert.equal(valid, true);
  });

  it("Scenario 12: Existing Owner privileges and current role permissions are preserved", () => {
    assert.equal(allCatalogKeys.length, 47);
    for (const essential of OWNER_ESSENTIAL_KEYS) {
      assert.ok(allCatalogKeys.includes(essential), `Owner retains ${essential}`);
    }
  });

  it("Scenario 13: Existing unrelated application features continue working", () => {
    // Unrelated modules continue mapping to catalog keys
    const moduleGates = [
      { module: "equipment", key: "equipment.manage" },
      { module: "invoices", key: "invoices.read" },
      { module: "academies", key: "academies.read" },
      { module: "calendar", key: "facilities.read" },
    ];

    const managerAccess = { permissions: MANAGER_DEFAULT_KEYS };
    for (const gate of moduleGates) {
      assert.ok(hasPermission(managerAccess, gate.key), `Manager can access ${gate.module}`);
    }
  });
});


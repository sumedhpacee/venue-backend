/**
 * Pure effective-permission resolution + override write policy (unit-tested).
 */

import { OWNER_ESSENTIAL_KEYS, normalizeRoleName } from "./venue-role-defaults.js";

export const sortedUnique = (keys = []) =>
  [...new Set((keys || []).map(String))].sort();

/**
 * @param {{ roleKeys: string[], grants?: string[], denies?: string[], roleName?: string }} args
 * @returns {string[]}
 */
export const computeEffectivePermissions = ({
  roleKeys = [],
  grants = [],
  denies = [],
  roleName = "",
}) => {
  const role = new Set(sortedUnique(roleKeys));
  const grantSet = new Set(sortedUnique(grants));
  const denySet = new Set(sortedUnique(denies));
  const merged = new Set([...role, ...grantSet]);
  for (const d of denySet) merged.delete(d);
  if (normalizeRoleName(roleName) === "owner") {
    for (const k of OWNER_ESSENTIAL_KEYS) merged.add(k);
  }
  return [...merged].sort();
};

/**
 * Validate a proposed override write. Throws { status, message } on failure.
 * Does not touch the database — callers apply writes only after this succeeds.
 *
 * Manager (staff.invite, no roles.manage): deny-only; denies validated against
 * target role keys; manager need NOT possess those keys.
 * Owner (roles.manage): grants must be ⊆ actorPermissions and never include roles.manage.
 */
export const assertOverrideWritePolicy = ({
  actorStaffAccountId,
  targetStaffAccountId,
  actorPermissions = [],
  actorHasRolesManage,
  actorHasStaffInvite,
  targetRoleName,
  targetRolePermissions = [],
  grants = [],
  denies = [],
  targetInScope,
}) => {
  if (!targetInScope) {
    throw Object.assign(new Error("Staff member not found in this organisation venue"), {
      status: 404,
    });
  }
  if (String(actorStaffAccountId) === String(targetStaffAccountId)) {
    throw Object.assign(new Error("Cannot modify your own individual permissions"), {
      status: 403,
    });
  }

  const g = sortedUnique(grants);
  const d = sortedUnique(denies);
  const actorSet = new Set(actorPermissions || []);
  const targetRoleSet = new Set(targetRolePermissions || []);
  const targetIsOwner = normalizeRoleName(targetRoleName) === "owner";

  if (actorHasRolesManage) {
    if (g.includes("roles.manage")) {
      throw Object.assign(
        new Error("Cannot grant roles.manage through individual overrides"),
        { status: 403 },
      );
    }
    for (const key of g) {
      if (!actorSet.has(key)) {
        throw Object.assign(
          new Error(`Cannot grant permission you do not have: ${key}`),
          { status: 403 },
        );
      }
    }
    if (targetIsOwner) {
      for (const key of d) {
        if (OWNER_ESSENTIAL_KEYS.includes(key)) {
          throw Object.assign(
            new Error(`Cannot restrict essential owner permission: ${key}`),
            { status: 403 },
          );
        }
      }
    }
    return { mode: "owner", grants: g, denies: d };
  }

  if (!actorHasStaffInvite) {
    throw Object.assign(new Error("Missing permission"), { status: 403 });
  }
  if (g.length > 0) {
    throw Object.assign(
      new Error("Managers cannot grant individual permissions"),
      { status: 403 },
    );
  }
  if (targetIsOwner) {
    throw Object.assign(
      new Error("Managers cannot modify owner individual permissions"),
      { status: 403 },
    );
  }
  for (const key of d) {
    if (!targetRoleSet.has(key)) {
      throw Object.assign(
        new Error(
          `Can only restrict permissions inherited from the target role: ${key}`,
        ),
        { status: 403 },
      );
    }
  }
  return { mode: "manager", grants: [], denies: d };
};

/** After role change: no overrides should remain. */
export const overridesAfterRoleChange = () => ({ grants: [], denies: [] });

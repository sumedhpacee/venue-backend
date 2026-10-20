/**
 * Privilege-escalation guards shared by invites and role-change.
 */

import { normalizeRoleName } from "./venue-role-defaults.js";

export const assertActorCanAssignRole = ({ actorRoleName, targetRoleName }) => {
  const actor = normalizeRoleName(actorRoleName);
  const target = normalizeRoleName(targetRoleName);

  if (target === "owner" && actor !== "owner") {
    throw Object.assign(new Error("Only an Organisation Owner can assign the Owner role"), {
      status: 403,
    });
  }

  if (target === "manager" && actor !== "owner") {
    throw Object.assign(
      new Error("Only an Organisation Owner can assign the Manager role"),
      { status: 403 },
    );
  }
};

export const assertCustomRoleCreateAllowed = () => {
  throw Object.assign(new Error("Custom roles are not allowed"), { status: 403 });
};

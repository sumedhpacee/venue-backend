/**
 * Central default permission sets for VenueOS system roles.
 * Effective grants live in role_permissions; these defaults are code-owned.
 */

export const SYSTEM_ROLE_NAMES = ["owner", "manager", "staff", "finance"];

/** Permissions the owner role must always retain (server-enforced). */
export const OWNER_ESSENTIAL_KEYS = [
  "roles.manage",
  "staff.invite",
  "staff.read",
  "org.read",
  "venue.read",
];

export const MANAGER_DEFAULT_KEYS = [
  "org.read",
  "staff.read",
  "staff.invite",
  "venue.read",
  "venue.update",
  "bookings.read",
  "bookings.create",
  "bookings.cancel",
  "facilities.read",
  "facilities.manage",
  "allocations.manage",
  "customers.read",
  "customers.write",
  "pricing.manage",
  "invoices.read",
  "invoices.write",
  "payments.read",
  "payments.refund",
  "payments.allocate",
  "reviews.reply",
  "reports.read",
  "memberships.read",
  "memberships.manage",
  "academies.read",
  "academies.manage",
  "equipment.read",
  "equipment.manage",
  "maintenance.read",
  "maintenance.manage",
  "events.read",
  "events.manage",
  "settlements.read",
  "settlements.manage",
  "venue_setup.read",
  "venue_setup.manage",
  "campaigns.read",
  "campaigns.manage",
  "growth_credits.read",
  "growth_credits.post",
  "ad_wallet.read",
  "ad_wallet.post",
  "support.read",
  "support.manage",
  "audit.read",
];

export const STAFF_DEFAULT_KEYS = [
  "venue.read",
  "bookings.read",
  "bookings.create",
  "facilities.read",
  "customers.read",
  "customers.write",
  "invoices.read",
  "payments.read",
  "reports.read",
  "memberships.read",
  "memberships.manage",
  "academies.read",
  "academies.manage",
  "equipment.read",
  "equipment.manage",
  "maintenance.read",
  "maintenance.manage",
  "events.read",
  "events.manage",
  "settlements.read",
  "venue_setup.read",
  "campaigns.read",
  "growth_credits.read",
  "ad_wallet.read",
  "support.read",
  "support.manage",
  "audit.read",
];

export const FINANCE_DEFAULT_KEYS = [
  "org.read",
  "venue.read",
  "bookings.read",
  "customers.read",
  "invoices.read",
  "invoices.write",
  "payments.read",
  "payments.refund",
  "payments.allocate",
  "settlements.read",
  "settlements.manage",
  "pricing.manage",
  "reports.read",
  "memberships.read",
  "audit.read",
];

const ROLE_DEFAULTS = {
  owner: null, // all catalog keys — resolved at grant time
  manager: MANAGER_DEFAULT_KEYS,
  staff: STAFF_DEFAULT_KEYS,
  finance: FINANCE_DEFAULT_KEYS,
};

export const normalizeRoleName = (name) => String(name || "").trim().toLowerCase();

/**
 * @param {string} name
 * @param {string[]|null} [allCatalogKeys] required when name is owner
 * @returns {string[]}
 */
export const defaultKeysForRole = (name, allCatalogKeys = null) => {
  const key = normalizeRoleName(name);
  if (key === "owner") {
    if (!Array.isArray(allCatalogKeys)) {
      throw new Error("defaultKeysForRole(owner) requires allCatalogKeys");
    }
    return [...allCatalogKeys].sort();
  }
  const defaults = ROLE_DEFAULTS[key];
  if (!defaults) return [];
  return [...defaults].sort();
};

export const sortedUniqueKeys = (keys = []) =>
  [...new Set((keys || []).map(String))].sort();

export const setsEqual = (a = [], b = []) => {
  const aa = sortedUniqueKeys(a);
  const bb = sortedUniqueKeys(b);
  if (aa.length !== bb.length) return false;
  return aa.every((k, i) => k === bb[i]);
};

/**
 * @returns {{ willAdd: string[], willRemove: string[] }}
 */
export const diffAgainstDefaults = (roleName, effectiveKeys, allCatalogKeys = null) => {
  const defaults = defaultKeysForRole(roleName, allCatalogKeys);
  const effective = new Set(sortedUniqueKeys(effectiveKeys));
  const def = new Set(defaults);
  return {
    willAdd: defaults.filter((k) => !effective.has(k)),
    willRemove: [...effective].filter((k) => !def.has(k)).sort(),
  };
};

/**
 * @throws {{ status: number, message: string }}
 */
export const assertOwnerEssentials = (roleName, permissionKeys) => {
  if (normalizeRoleName(roleName) !== "owner") return;
  const set = new Set(permissionKeys || []);
  if (set.size === 0) {
    throw Object.assign(
      new Error("Owner role cannot have an empty permission set"),
      { status: 400 },
    );
  }
  const missing = OWNER_ESSENTIAL_KEYS.filter((k) => !set.has(k));
  if (missing.length) {
    throw Object.assign(
      new Error(
        `Owner role must retain essential permissions: ${missing.join(", ")}`,
      ),
      { status: 400 },
    );
  }
};

export const displayNameForRole = (name) => {
  const n = normalizeRoleName(name);
  if (n === "finance") return "Finance Team";
  if (n === "owner") return "Owner";
  if (n === "manager") return "Manager";
  if (n === "staff") return "Staff";
  return name;
};

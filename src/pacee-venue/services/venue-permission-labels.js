/**
 * Human-readable labels for VenueOS permission keys (emails + Roles UI).
 * Keys must match the DB permissions catalog.
 */

export const PERMISSION_LABELS = {
  "org.read": "View organisation details",
  "org.update": "Update organisation settings",
  "staff.read": "View staff directory",
  "staff.invite": "Invite staff members",
  "staff.manage": "Manage staff directory entries",
  "roles.manage": "Manage roles and permissions",
  "venue.read": "View venue profile",
  "venue.update": "Update venue settings",
  "bookings.read": "View bookings",
  "bookings.create": "Create bookings",
  "bookings.cancel": "Cancel bookings",
  "facilities.read": "View facilities",
  "facilities.manage": "Manage facilities",
  "allocations.manage": "Manage facility allocations",
  "customers.read": "View customers",
  "customers.write": "Create and update customers",
  "memberships.read": "View memberships",
  "memberships.manage": "Manage memberships",
  "academies.read": "View academies",
  "academies.manage": "Manage academies",
  "payments.read": "View payments",
  "payments.allocate": "Allocate payments",
  "payments.refund": "Request refunds",
  "invoices.read": "View invoices",
  "invoices.write": "Create and update invoices",
  "settlements.read": "View settlements",
  "settlements.manage": "Manage settlements",
  "pricing.manage": "Manage pricing rules",
  "equipment.read": "View equipment",
  "equipment.manage": "Manage equipment",
  "maintenance.read": "View maintenance tasks",
  "maintenance.manage": "Manage maintenance",
  "events.read": "View events",
  "events.manage": "Manage events",
  "campaigns.read": "View campaigns",
  "campaigns.manage": "Manage campaigns",
  "growth_credits.read": "View growth credits",
  "growth_credits.post": "Post growth credit ledger entries",
  "ad_wallet.read": "View ad wallet",
  "ad_wallet.post": "Post ad wallet ledger entries",
  "reviews.reply": "Reply to reviews",
  "reports.read": "View reports",
  "venue_setup.read": "View venue setup",
  "venue_setup.manage": "Manage venue setup",
  "support.read": "View support tickets",
  "support.manage": "Manage support tickets",
  "audit.read": "View audit logs",
};

export const MODULE_ORDER = [
  ["Operate", ["bookings", "facilities", "allocations"]],
  ["Customers", ["customers", "memberships", "academies"]],
  ["Money", ["payments", "invoices", "settlements", "pricing"]],
  ["Operations", ["staff", "roles", "equipment", "maintenance", "events"]],
  ["Grow", ["campaigns", "growth_credits", "ad_wallet", "reviews"]],
  ["Control", ["reports", "venue", "venue_setup", "org", "support", "audit"]],
];

export const labelForPermission = (key) =>
  PERMISSION_LABELS[key] || key.replace(/\./g, " → ");

/**
 * Group permission keys into module sections.
 * @param {string[]} keys
 * @returns {{ module: string, keys: string[], actions: string[] }[]}
 */
export const groupPermissionsForEmail = (keys = []) => {
  const set = new Set(keys);
  const sections = [];
  for (const [module, prefixes] of MODULE_ORDER) {
    const matched = [...set]
      .filter((k) => prefixes.some((p) => k === p || k.startsWith(`${p}.`)))
      .sort();
    if (matched.length) {
      sections.push({
        module,
        keys: matched,
        actions: matched.map(labelForPermission),
      });
    }
  }
  const covered = new Set(sections.flatMap((s) => s.keys));
  const other = [...set].filter((k) => !covered.has(k)).sort();
  if (other.length) {
    sections.push({
      module: "Other",
      keys: other,
      actions: other.map(labelForPermission),
    });
  }
  return sections;
};

/** Group a full catalog for the Roles UI (all keys, not only enabled). */
export const groupPermissionCatalog = (catalogKeys = []) =>
  groupPermissionsForEmail(catalogKeys);

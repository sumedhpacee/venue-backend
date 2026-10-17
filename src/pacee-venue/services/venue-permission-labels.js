/**
 * Human-readable labels for VenueOS permission keys (emails + Roles UI).
 * Keys must match the DB permissions catalog.
 * Titles stay aligned with pacee-venue permissionLabels.ts.
 */

export const PERMISSION_LABELS = {
  "org.read": "View Organisation Details",
  "org.update": "Update Organisation Settings",
  "staff.read": "View Staff Directory",
  "staff.invite": "Invite Staff Members",
  "staff.manage": "Manage Staff Directory",
  "roles.manage": "Manage Staff Roles & Permissions",
  "venue.read": "View Venue Profile",
  "venue.update": "Update Venue Profile",
  "venue_setup.read": "View Venue Operating Setup",
  "venue_setup.manage": "Manage Venue Operating Setup",
  "bookings.read": "View Bookings",
  "bookings.create": "Create Bookings",
  "bookings.cancel": "Cancel Bookings",
  "facilities.read": "View Facilities",
  "facilities.manage": "Manage Facilities",
  "allocations.manage": "Manage Facility Allocations",
  "customers.read": "View Customers",
  "customers.write": "Create & Update Customers",
  "memberships.read": "View Memberships",
  "memberships.manage": "Manage Memberships",
  "academies.read": "View Academies & Coaching",
  "academies.manage": "Manage Academies & Coaching",
  "payments.read": "View Payments",
  "payments.allocate": "Allocate Payments to Bookings",
  "payments.refund": "Request Payment Refunds",
  "invoices.read": "View Invoices",
  "invoices.write": "Create & Update Invoices",
  "settlements.read": "View Settlements",
  "settlements.manage": "Manage Settlements",
  "pricing.manage": "Manage Venue Pricing",
  "equipment.read": "View Equipment",
  "equipment.manage": "Manage Equipment",
  "maintenance.read": "View Maintenance Tasks",
  "maintenance.manage": "Manage Maintenance Tasks",
  "events.read": "View Events",
  "events.manage": "Manage Events",
  "campaigns.read": "View Marketing Campaigns",
  "campaigns.manage": "Manage Marketing Campaigns",
  "growth_credits.read": "View Growth Credits",
  "growth_credits.post": "Post Growth Credit Entries",
  "ad_wallet.read": "View Ad Wallet",
  "ad_wallet.post": "Post Ad Wallet Entries",
  "reviews.reply": "Reply to Customer Reviews",
  "reports.read": "View Reports & Overview",
  "support.read": "View Support Tickets",
  "support.manage": "Manage Support Tickets",
  "audit.read": "View Audit History",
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

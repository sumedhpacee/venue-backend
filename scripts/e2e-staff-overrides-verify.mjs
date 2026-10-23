/**
 * Live E2E verification of individual staff permission overrides.
 * Prints statuses and DB counts only — never tokens or secrets.
 *
 * Usage: node scripts/e2e-staff-overrides-verify.mjs
 */
import "dotenv/config";
import { assertVenueWriteTarget } from "../src/config/venue-db-safety.js";

assertVenueWriteTarget(process.env, {
  operation: "VenueOS staff-override E2E",
  optInEnv: "VENUEOS_IT_OK",
});

const { venueDb } = await import("../src/config/db-venue.js");
const { createCustomToken } = await import("../src/config/firebase-admin.js");
const { invalidateVenueAccessCache } =
  await import("../src/pacee-venue/services/venue-access.service.js");

const BASE = process.env.VENUE_API_BASE || "http://localhost:5001/api/v1/venue-dashboard";
const API_KEY = process.env.FIREBASE_WEB_API_KEY;
const ORG = "a6ca6edc-dd1b-454d-947c-cac03f4675b3";
const VENUE = 18;

const OWNER_EMAIL = "sumedh.jaltare@gmail.com";
const MANAGER_EMAIL = "sumedhpacee@gmail.com";
const STAFF_A_EMAIL = "standalone-test@example.com";

const report = [];
const log = (scenario, data) => {
  report.push({ scenario, ...data });
  console.log(JSON.stringify({ scenario, ...data }));
};

async function idTokenForEmail(email) {
  const rows = await venueDb`
    SELECT firebase_uid FROM staff_accounts WHERE lower(email) = ${email.toLowerCase()} LIMIT 1
  `;
  if (!rows[0]?.firebase_uid) throw new Error(`No firebase_uid for ${email}`);
  const custom = await createCustomToken(rows[0].firebase_uid);
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    },
  );
  const body = await res.json();
  if (!res.ok || !body.idToken) {
    throw new Error(`Token exchange failed for ${email}: ${res.status}`);
  }
  return body.idToken;
}

async function api(method, path, { token, body, venueId = VENUE } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Venue-Id": String(venueId),
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function overrideCount(staffAccountId) {
  const rows = await venueDb`
    SELECT count(*)::int AS n,
      count(*) FILTER (WHERE effect = 'grant')::int AS grants,
      count(*) FILTER (WHERE effect = 'deny')::int AS denies
    FROM staff_permission_overrides
    WHERE staff_account_id = ${staffAccountId}
      AND organisation_id = ${ORG}
      AND venue_id = ${VENUE};
  `;
  return rows[0];
}

async function rolePermCount(roleName) {
  const rows = await venueDb`
    SELECT count(*)::int AS n
    FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id
    WHERE r.organisation_id = ${ORG} AND lower(r.name) = ${roleName};
  `;
  return rows[0].n;
}

async function ensureStaffAAssignment() {
  const staff = await venueDb`
    SELECT id FROM staff_accounts WHERE lower(email) = ${STAFF_A_EMAIL} LIMIT 1
  `;
  const role = await venueDb`
    SELECT id FROM roles WHERE organisation_id = ${ORG} AND lower(name) = 'staff' LIMIT 1
  `;
  if (!staff[0] || !role[0]) throw new Error("Staff A or staff role missing");

  const existing = await venueDb`
    SELECT id, role_id, active FROM staff_assignments
    WHERE staff_account_id = ${staff[0].id}
      AND organisation_id = ${ORG}
      AND venue_id = ${VENUE}
    LIMIT 1;
  `;
  if (existing[0]?.active) {
    return { staffAccountId: staff[0].id, created: false };
  }
  if (existing[0]) {
    await venueDb`
      UPDATE staff_assignments
      SET active = true, role_id = ${role[0].id}, ends_at = NULL
      WHERE id = ${existing[0].id};
    `;
    return { staffAccountId: staff[0].id, created: false, reactivated: true };
  }
  await venueDb`
    INSERT INTO staff_assignments (
      staff_account_id, organisation_id, venue_id, role_id, starts_at, active, created_at
    ) VALUES (
      ${staff[0].id}, ${ORG}, ${VENUE}, ${role[0].id}, NOW(), true, NOW()
    );
  `;
  return { staffAccountId: staff[0].id, created: true };
}

async function main() {
  if (!API_KEY) throw new Error("FIREBASE_WEB_API_KEY missing");

  const table = await venueDb`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_name = 'staff_permission_overrides'
    ) AS ok;
  `;
  if (!table[0].ok) throw new Error("staff_permission_overrides missing — run migration 052");

  const setup = await ensureStaffAAssignment();
  const staffA = setup.staffAccountId;
  const manager = (
    await venueDb`SELECT id FROM staff_accounts WHERE lower(email)=${MANAGER_EMAIL} LIMIT 1`
  )[0].id;
  const owner = (
    await venueDb`SELECT id FROM staff_accounts WHERE lower(email)=${OWNER_EMAIL} LIMIT 1`
  )[0].id;

  log("setup", {
    venueId: VENUE,
    staffACreatedAssignment: setup.created,
    staffAReactivated: Boolean(setup.reactivated),
  });

  const ownerToken = await idTokenForEmail(OWNER_EMAIL);
  const managerToken = await idTokenForEmail(MANAGER_EMAIL);
  const staffAToken = await idTokenForEmail(STAFF_A_EMAIL);

  // Snapshot before
  const roleStaffBefore = await rolePermCount("staff");
  const staffABefore = await overrideCount(staffA);
  const managerBefore = await overrideCount(manager);

  // --- 1) Manager cannot grant; cannot PATCH roles ---
  const mgrGrant = await api("PUT", `/staff/${staffA}/permissions`, {
    token: managerToken,
    body: { grants: ["payments.read"], denies: [] },
  });
  const staffAAfterGrantAttempt = await overrideCount(staffA);
  log("1a_manager_grant", {
    method: "PUT",
    path: `/staff/${staffA}/permissions`,
    body: { grants: ["payments.read"], denies: [] },
    status: mgrGrant.status,
    error: mgrGrant.json?.error || null,
    db_overrides_before: staffABefore.n,
    db_overrides_after: staffAAfterGrantAttempt.n,
    db_unchanged: staffABefore.n === staffAAfterGrantAttempt.n,
  });

  const roles = await api("GET", "/roles", { token: ownerToken });
  const staffRoleId = roles.json?.roles?.find((r) => r.name === "staff")?.id;
  const mgrRolePatch = await api("PATCH", `/roles/${staffRoleId}`, {
    token: managerToken,
    body: { permissions: ["venue.read"] },
  });
  const roleStaffAfterPatch = await rolePermCount("staff");
  log("1b_manager_role_patch", {
    method: "PATCH",
    path: `/roles/${staffRoleId}`,
    status: mgrRolePatch.status,
    error: mgrRolePatch.json?.error || null,
    role_permissions_count_before: roleStaffBefore,
    role_permissions_count_after: roleStaffAfterPatch,
    db_unchanged: roleStaffBefore === roleStaffAfterPatch,
  });

  // --- Prep: strip payments.read from manager via owner deny so manager lacks it ---
  const stripMgr = await api("PUT", `/staff/${manager}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["payments.read"] },
  });
  log("prep_strip_manager_payments_read", {
    status: stripMgr.status,
    manager_effective_has_payments_read: Boolean(
      stripMgr.json?.effective?.includes("payments.read"),
    ),
  });

  // Warm manager access cache with stripped perms
  await api("GET", `/staff/${staffA}/permissions`, { token: managerToken });

  // --- 2) Manager restrict inherited key they no longer possess ---
  const beforeRestrict = await overrideCount(staffA);
  const mgrDeny = await api("PUT", `/staff/${staffA}/permissions`, {
    token: managerToken,
    body: { grants: [], denies: ["payments.read"] },
  });
  const afterRestrict = await overrideCount(staffA);
  log("2_manager_restrict_without_possessing", {
    method: "PUT",
    path: `/staff/${staffA}/permissions`,
    body: { grants: [], denies: ["payments.read"] },
    status: mgrDeny.status,
    error: mgrDeny.json?.error || null,
    staffA_effective_has_payments_read: Boolean(mgrDeny.json?.effective?.includes("payments.read")),
    db_denies_before: beforeRestrict.denies,
    db_denies_after: afterRestrict.denies,
  });

  // --- 4) Cache: Staff A session before owner change ---
  // Clear deny first so Staff A has payments.read, warm cache, then owner denies
  await api("POST", `/staff/${staffA}/permissions/reset`, { token: ownerToken });
  invalidateVenueAccessCache(staffA); // ensure clean start for cache scenario
  const staffAWarm = await api("GET", "/staff/me", { token: staffAToken });
  // Hit a permission-gated route to populate access cache
  const staffAFacilitiesBefore = await api("GET", "/roles", { token: staffAToken });
  // Owner denies reports.read on Staff A (staff role has reports.read)
  const ownerDenyA = await api("PUT", `/staff/${staffA}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["reports.read"] },
  });
  // Without logout: same Staff A token — effective should update after cache invalidation
  const staffAPermsAfter = await api("GET", `/staff/${staffA}/permissions`, {
    token: staffAToken,
  });
  // Also verify resolve via a second request as Staff A to roles (staff.read may fail)
  const staffAGetOwn = await api("GET", `/staff/${staffA}/permissions`, {
    token: ownerToken,
  });
  log("4_cache_invalidation_authenticated_session", {
    owner_put_status: ownerDenyA.status,
    staffA_get_own_effective_has_reports_read: Boolean(
      staffAGetOwn.json?.effective?.includes("reports.read"),
    ),
    staffA_token_get_status: staffAPermsAfter.status,
    staffA_token_effective_has_reports_read:
      staffAPermsAfter.status === 200
        ? Boolean(staffAPermsAfter.json?.effective?.includes("reports.read"))
        : null,
    note:
      staffAPermsAfter.status === 403
        ? "Staff A may lack staff.read to read own permissions via GET; used owner GET for effective check"
        : "Staff A could read own permissions",
    warm_roles_status: staffAFacilitiesBefore.status,
    me_status: staffAWarm.status,
  });

  // --- 3) Owner grant/revoke Staff A; Staff B (manager) + role_permissions unchanged ---
  const mgrOverridesBeforeOwnerOps = await overrideCount(manager);
  // Reset manager strip for cleaner B baseline? keep manager strip; count B's grant/deny for payments
  const roleCountBefore = await rolePermCount("staff");
  const ownerGrant = await api("PUT", `/staff/${staffA}/permissions`, {
    token: ownerToken,
    body: { grants: ["pricing.manage"], denies: ["reports.read"] },
  });
  const staffAAfterOwner = await overrideCount(staffA);
  const managerAfterOwnerOps = await overrideCount(manager);
  const roleCountAfter = await rolePermCount("staff");
  // Owner revoke grant (remove pricing.manage)
  const ownerRevoke = await api("PUT", `/staff/${staffA}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["reports.read"] },
  });
  const staffAAfterRevoke = await overrideCount(staffA);
  const managerAfterRevoke = await overrideCount(manager);
  log("3_owner_grant_revoke_isolation", {
    grant_status: ownerGrant.status,
    revoke_status: ownerRevoke.status,
    staffA_grants_after_grant: staffAAfterOwner.grants,
    staffA_denies_after_grant: staffAAfterOwner.denies,
    staffA_grants_after_revoke: staffAAfterRevoke.grants,
    staffA_denies_after_revoke: staffAAfterRevoke.denies,
    manager_overrides_before: mgrOverridesBeforeOwnerOps,
    manager_overrides_after_grant: managerAfterOwnerOps,
    manager_overrides_after_revoke: managerAfterRevoke,
    manager_overrides_unchanged_by_staffA_ops:
      managerAfterOwnerOps.n === mgrOverridesBeforeOwnerOps.n &&
      managerAfterRevoke.n === managerAfterOwnerOps.n,
    role_permissions_staff_before: roleCountBefore,
    role_permissions_staff_after: roleCountAfter,
    role_permissions_unchanged: roleCountBefore === roleCountAfter,
    owner_grant_effective_has_pricing: Boolean(
      ownerGrant.json?.effective?.includes("pricing.manage"),
    ),
    owner_revoke_effective_has_pricing: Boolean(
      ownerRevoke.json?.effective?.includes("pricing.manage"),
    ),
  });

  // --- 5) Reset Staff A only ---
  const mgrBeforeReset = await overrideCount(manager);
  // Ensure manager still has its deny from prep
  const resetA = await api("POST", `/staff/${staffA}/permissions/reset`, {
    token: ownerToken,
  });
  const staffAAfterReset = await overrideCount(staffA);
  const mgrAfterReset = await overrideCount(manager);
  log("5_reset_staffA_only", {
    status: resetA.status,
    staffA_overrides_after: staffAAfterReset.n,
    manager_overrides_before: mgrBeforeReset.n,
    manager_overrides_after: mgrAfterReset.n,
    manager_unchanged: mgrBeforeReset.n === mgrAfterReset.n,
  });

  // --- 6) Out of scope / cross-org ---
  const fakeStaff = "00000000-0000-4000-8000-000000000001";
  const cross = await api("PUT", `/staff/${fakeStaff}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["venue.read"] },
  });
  const wrongVenue = await api("PUT", `/staff/${staffA}/permissions`, {
    token: ownerToken,
    venueId: 14,
    body: { grants: [], denies: ["venue.read"] },
  });
  log("6_out_of_scope", {
    unknown_staff_status: cross.status,
    unknown_staff_error: cross.json?.error || null,
    wrong_venue_status: wrongVenue.status,
    wrong_venue_error: wrongVenue.json?.error || null,
  });

  // Restore manager overrides so we leave manager usable
  const restoreMgr = await api("POST", `/staff/${manager}/permissions/reset`, {
    token: ownerToken,
  });
  log("cleanup_restore_manager_overrides", {
    status: restoreMgr.status,
    manager_overrides: await overrideCount(manager),
  });

  console.log("\n=== SUMMARY ===");
  for (const row of report) {
    if (
      row.scenario === "setup" ||
      row.scenario.startsWith("prep") ||
      row.scenario.startsWith("cleanup")
    )
      continue;
    console.log(row.scenario, "→", row.status ?? row.grant_status ?? "see fields");
  }
}

main().catch((e) => {
  console.error(JSON.stringify({ fatal: e.message }));
  process.exit(1);
});

/**
 * Live E2E verification of individual staff permission overrides.
 *
 * The API is started in this process on an ephemeral loopback port. This makes
 * the HTTP handlers and verifier share the guarded NEW_VENUE_DB_URL.
 */
import "dotenv/config";
import {
  assertIntegrationCheck,
  assertVenueIntegrationSafety,
  runIntegrationCleanupSteps,
  selectRunCreatedIds,
} from "../src/config/venue-integration-safety.js";

const safety = assertVenueIntegrationSafety(process.env, {
  operation: "VenueOS staff-override E2E",
  requireEmbeddedApi: true,
  requireFirebaseEmulator: true,
});

const ORG = String(process.env.VENUEOS_IT_ORG_ID || "").trim();
const VENUE = Number(process.env.VENUEOS_IT_VENUE_ID);
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ORG)) {
  throw new Error("VenueOS staff-override E2E refused: VENUEOS_IT_ORG_ID must be a UUID");
}
if (!Number.isInteger(VENUE) || VENUE <= 0) {
  throw new Error(
    "VenueOS staff-override E2E refused: VENUEOS_IT_VENUE_ID must be a positive integer",
  );
}

const { venueDb } = await import("../src/config/db-venue.js");
const { createCustomToken } = await import("../src/config/firebase-admin.js");
const { invalidateVenueAccessCache } =
  await import("../src/pacee-venue/services/venue-access.service.js");
const { default: app } = await import("../src/app.js");

const OWNER_EMAIL = safety.identities.owner;
const MANAGER_EMAIL = safety.identities.manager;
const STAFF_EMAIL = safety.identities.staff;
const API_KEY = "venueos-emulator-key";
let baseUrl = null;
let embeddedServer = null;
let cleanupAccountIds = [];
let baselineAuditIds = new Set();

const report = [];
const log = (scenario, data) => {
  report.push({ scenario, ...data });
  console.log(JSON.stringify({ scenario, ...data }));
};

const assertCheck = (condition, message) => assertIntegrationCheck(condition, message);

async function startEmbeddedApi() {
  embeddedServer = await new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
  });
  const address = embeddedServer.address();
  if (!address || typeof address === "string") {
    throw new Error("VenueOS staff-override E2E refused: embedded API address unavailable");
  }
  baseUrl = `http://127.0.0.1:${address.port}/api/v1/venue-dashboard`;
}

async function stopEmbeddedApi() {
  if (!embeddedServer) return;
  await new Promise((resolve, reject) => {
    embeddedServer.close((error) => (error ? reject(error) : resolve()));
  });
  embeddedServer = null;
}

const tokenExchangeUrl = () => {
  const { host, port } = safety.authentication.emulator;
  return `http://${host}:${port}/v1/accounts:signInWithCustomToken?key=${API_KEY}`;
};

async function idTokenForAccount(account) {
  const custom = await createCustomToken(account.firebase_uid);
  const response = await fetch(tokenExchangeUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.idToken) {
    throw new Error(`Token exchange failed for synthetic ${account.role_name}: ${response.status}`);
  }
  return body.idToken;
}

async function api(method, path, { token, body, venueId = VENUE } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Venue-Id": String(venueId),
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  return { status: response.status, json: await response.json().catch(() => null) };
}

async function loadSyntheticAccount(email, expectedRoles) {
  const allowedRoles = Array.isArray(expectedRoles) ? expectedRoles : [expectedRoles];
  const rows = await venueDb`
    SELECT a.id, a.firebase_uid, lower(r.name) AS role_name
    FROM staff_accounts a
    JOIN staff_assignments sa ON sa.staff_account_id = a.id
    JOIN roles r ON r.id = sa.role_id
    WHERE lower(a.email) = ${email.toLowerCase()}
      AND a.status = 'active'
      AND sa.organisation_id = ${ORG}
      AND sa.venue_id = ${VENUE}
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
    LIMIT 1;
  `;
  const account = rows[0];
  if (!account?.firebase_uid || !allowedRoles.includes(account.role_name)) {
    throw new Error(`Run-scoped synthetic ${allowedRoles.join("/")} fixture is missing or invalid`);
  }
  return account;
}

async function overrideCount(staffAccountId, venueId = VENUE) {
  const rows = await venueDb`
    SELECT count(*)::int AS n,
      count(*) FILTER (WHERE effect = 'grant')::int AS grants,
      count(*) FILTER (WHERE effect = 'deny')::int AS denies
    FROM staff_permission_overrides
    WHERE staff_account_id = ${staffAccountId}
      AND organisation_id = ${ORG}
      AND venue_id = ${venueId};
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

async function loadScopedAuditIds() {
  if (cleanupAccountIds.length === 0) return new Set();
  const [ownerId, managerId, staffId] = cleanupAccountIds;
  const rows = await venueDb`
    SELECT id
    FROM audit_events
    WHERE organisation_id = ${ORG}
      AND venue_id = ${VENUE}
      AND staff_account_id IN (${ownerId}, ${managerId}, ${staffId})
      AND target_type = 'staff_accounts'
      AND target_id IN (${String(ownerId)}, ${String(managerId)}, ${String(staffId)})
      AND action IN ('staff.permissions_updated', 'staff.permissions_reset');
  `;
  return new Set(rows.map((row) => String(row.id)));
}

async function cleanupRunScopedOverrides() {
  if (cleanupAccountIds.length === 0) return;
  const failures = [];
  let createdAuditIds = [];
  try {
    const currentAuditIds = await loadScopedAuditIds();
    createdAuditIds = selectRunCreatedIds([...baselineAuditIds], [...currentAuditIds]);
  } catch (error) {
    failures.push(error);
  }

  const cleanupSteps = [];
  for (const staffAccountId of cleanupAccountIds) {
    cleanupSteps.push(async () => {
      await venueDb`
        DELETE FROM staff_permission_overrides
        WHERE staff_account_id = ${staffAccountId}
          AND organisation_id = ${ORG}
          AND venue_id = ${VENUE};
      `;
    });
    cleanupSteps.push(async () => invalidateVenueAccessCache(staffAccountId));
  }

  for (const auditId of createdAuditIds) {
    cleanupSteps.push(async () => {
      await venueDb`
        DELETE FROM audit_events
        WHERE id = ${auditId}
          AND organisation_id = ${ORG};
      `;
    });
  }

  await runIntegrationCleanupSteps(cleanupSteps, failures);
}

async function main() {
  const table = await venueDb`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_name = 'staff_permission_overrides'
    ) AS ok;
  `;
  if (!table[0].ok) throw new Error("staff_permission_overrides missing — migration 052 required");

  const owner = await loadSyntheticAccount(OWNER_EMAIL, ["owner", "organisation owner"]);
  const manager = await loadSyntheticAccount(MANAGER_EMAIL, "manager");
  const staff = await loadSyntheticAccount(STAFF_EMAIL, "staff");

  const runAccountIds = [owner.id, manager.id, staff.id];
  const baselineCounts = await Promise.all(runAccountIds.map((id) => overrideCount(id)));
  assertCheck(
    baselineCounts.every((count) => count.n === 0),
    "run-scoped synthetic accounts must start without permission overrides",
  );
  cleanupAccountIds = runAccountIds;
  baselineAuditIds = await loadScopedAuditIds();

  await startEmbeddedApi();
  const ownerToken = await idTokenForAccount(owner);
  const managerToken = await idTokenForAccount(manager);
  const staffToken = await idTokenForAccount(staff);

  const bindingProbe = await api("GET", "/staff/me", { token: staffToken });
  assertCheck(bindingProbe.status === 200, "embedded API authentication probe failed");
  assertCheck(
    bindingProbe.json?.me?.id === staff.id,
    "embedded API uses a different staff fixture",
  );
  assertCheck(
    String(bindingProbe.json?.organisationId) === ORG &&
      Number(bindingProbe.json?.venueId) === VENUE,
    "embedded API is not bound to the guarded organisation and venue",
  );
  log("setup", { venueId: VENUE, fixtureMode: "precreated-run-scoped-only", api: "embedded" });

  const staffBefore = await overrideCount(staff.id);
  const managerGrant = await api("PUT", `/staff/${staff.id}/permissions`, {
    token: managerToken,
    body: { grants: ["payments.read"], denies: [] },
  });
  const staffAfterManagerGrant = await overrideCount(staff.id);
  assertCheck(managerGrant.status === 403, "manager unexpectedly granted a permission");
  assertCheck(staffAfterManagerGrant.n === staffBefore.n, "manager grant attempt changed DB state");
  log("manager_grant_denied", { status: managerGrant.status, dbUnchanged: true });

  const stripManager = await api("PUT", `/staff/${manager.id}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["payments.read"] },
  });
  const managerAfterStrip = await overrideCount(manager.id);
  assertCheck(stripManager.status === 200, "owner could not restrict synthetic manager");
  assertCheck(managerAfterStrip.denies === 1, "manager restriction was not persisted exactly once");

  const managerDeny = await api("PUT", `/staff/${staff.id}/permissions`, {
    token: managerToken,
    body: { grants: [], denies: ["payments.read"] },
  });
  const staffAfterManagerDeny = await overrideCount(staff.id);
  assertCheck(managerDeny.status === 200, "manager could not restrict inherited permission");
  assertCheck(staffAfterManagerDeny.denies === 1, "manager restriction did not reach guarded DB");
  log("manager_restricts_inherited_permission", {
    status: managerDeny.status,
    effectiveHasPaymentsRead: Boolean(managerDeny.json?.effective?.includes("payments.read")),
  });

  const warm = await api("GET", "/reports/summary", { token: staffToken });
  assertCheck(warm.status === 200, "reports.read cache warm-up failed");
  const ownerDeny = await api("PUT", `/staff/${staff.id}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["reports.read"] },
  });
  const ownerRead = await api("GET", `/staff/${staff.id}/permissions`, { token: ownerToken });
  const staffAfterDeny = await api("GET", "/reports/summary", { token: staffToken });
  assertCheck(ownerDeny.status === 200 && ownerRead.status === 200, "owner deny/read failed");
  assertCheck(
    !ownerRead.json?.effective?.includes("reports.read"),
    "cache retained a denied permission",
  );
  assertCheck(staffAfterDeny.status === 403, "same staff session retained cached reports access");
  log("cache_invalidation", {
    status: ownerDeny.status,
    warmStatus: warm.status,
    sameSessionAfterDenyStatus: staffAfterDeny.status,
  });

  const roleBefore = await rolePermCount("staff");
  const managerBeforeOwnerOps = await overrideCount(manager.id);
  const ownerGrant = await api("PUT", `/staff/${staff.id}/permissions`, {
    token: ownerToken,
    body: { grants: ["pricing.manage"], denies: ["reports.read"] },
  });
  const afterGrant = await overrideCount(staff.id);
  const ownerRevoke = await api("PUT", `/staff/${staff.id}/permissions`, {
    token: ownerToken,
    body: { grants: [], denies: ["reports.read"] },
  });
  const afterRevoke = await overrideCount(staff.id);
  const managerAfterOwnerOps = await overrideCount(manager.id);
  const roleAfter = await rolePermCount("staff");
  assertCheck(ownerGrant.status === 200 && ownerRevoke.status === 200, "owner grant/revoke failed");
  assertCheck(
    afterGrant.grants === 1 && afterRevoke.grants === 0,
    "grant/revoke DB state is wrong",
  );
  assertCheck(managerAfterOwnerOps.n === managerBeforeOwnerOps.n, "staff override changed manager");
  assertCheck(roleAfter === roleBefore, "individual override changed role permissions");
  log("owner_grant_revoke_isolation", { grantStatus: 200, revokeStatus: 200, roleUnchanged: true });

  const managerBeforeReset = await overrideCount(manager.id);
  const reset = await api("POST", `/staff/${staff.id}/permissions/reset`, { token: ownerToken });
  const staffAfterReset = await overrideCount(staff.id);
  const managerAfterReset = await overrideCount(manager.id);
  assertCheck(reset.status === 200 && staffAfterReset.n === 0, "staff reset failed");
  assertCheck(
    managerAfterReset.n === managerBeforeReset.n,
    "staff reset changed manager overrides",
  );
  log("reset_isolation", { status: reset.status, staffOverrides: 0, managerUnchanged: true });

  console.log(JSON.stringify({ result: "PASS", scenarios: report.length }));
}

async function run() {
  try {
    await main();
  } catch (error) {
    console.error(JSON.stringify({ fatal: error.message }));
    process.exitCode = 1;
  } finally {
    try {
      await cleanupRunScopedOverrides();
    } finally {
      await stopEmbeddedApi();
    }
  }
}

run().catch((error) => {
  console.error(JSON.stringify({ cleanupFatal: error.message }));
  process.exitCode = 1;
});

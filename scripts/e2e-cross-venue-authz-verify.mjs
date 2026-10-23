/**
 * Authenticated cross-venue AuthZ E2E (read-only HTTP GETs).
 *
 * Safety:
 * - Never prints tokens, cookies, or secrets.
 * - Uses Firebase Admin custom-token exchange (same pattern as e2e-staff-overrides-verify.mjs).
 * - Does not INSERT/UPDATE/DELETE assignments or venue data.
 *
 * Prerequisites:
 * - NEW_VENUE_DB_URL, Firebase Admin credentials, and a loopback Auth Emulator
 * - Test staff accounts with firebase_uid (override via env)
 *
 * The API is started in-process on an ephemeral loopback port so it necessarily
 * shares the guarded database environment used by the direct verification queries.
 */
import "dotenv/config";
import { assertVenueIntegrationSafety } from "../src/config/venue-integration-safety.js";

const safety = assertVenueIntegrationSafety(process.env, {
  operation: "VenueOS cross-venue authorization E2E",
  requireEmbeddedApi: true,
  requireFirebaseEmulator: true,
});
const { venueDb } = await import("../src/config/db-venue.js");
const { createCustomToken } = await import("../src/config/firebase-admin.js");
const { default: app } = await import("../src/app.js");

let baseUrl = null;
let embeddedServer = null;
const API_KEY = "venueos-emulator-key";
const STAFF_EMAIL = safety.identities.staff;
const OWNER_EMAIL = safety.identities.owner;
const MANAGER_EMAIL = safety.identities.manager;
const ENDED_STAFF_EMAIL = safety.identities.endedStaff;

const tokenExchangeUrl = () => {
  const endpoint = `http://${safety.authentication.emulator.host}:${safety.authentication.emulator.port}`;
  return `${endpoint}/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(API_KEY)}`;
};

async function startEmbeddedApi() {
  embeddedServer = await new Promise((resolve, reject) => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
  });
  const address = embeddedServer.address();
  if (!address || typeof address === "string") {
    throw new Error("Embedded VenueOS API address unavailable");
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

const results = [];
const record = (id, status, detail = {}) => {
  const row = { id, status, ...detail };
  results.push(row);
  console.log(JSON.stringify(row));
};

async function idTokenForEmail(email) {
  const rows = await venueDb`
    SELECT id, status, firebase_uid
    FROM staff_accounts
    WHERE lower(email) = ${email.toLowerCase()}
    LIMIT 1
  `;
  if (!rows[0]?.firebase_uid) {
    throw new Error(`No firebase_uid for account`);
  }
  const custom = await createCustomToken(rows[0].firebase_uid);
  const res = await fetch(tokenExchangeUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const body = await res.json();
  if (!res.ok || !body.idToken) {
    throw new Error(`Token exchange failed (${res.status})`);
  }
  // Intentionally do not log or return custom token; only use idToken ephemerally.
  return { idToken: body.idToken, accountStatus: rows[0].status, staffAccountId: rows[0].id };
}

async function apiGet(path, { token, venueId } = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (venueId !== undefined && venueId !== null) {
    headers["X-Venue-Id"] = String(venueId);
  }
  const res = await fetch(`${baseUrl}${path}`, { method: "GET", headers });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function facilityVenueIds(json) {
  const list = Array.isArray(json?.facilities) ? json.facilities : [];
  return list
    .map((f) =>
      f && f.venueId != null ? Number(f.venueId) : f?.venue_id != null ? Number(f.venue_id) : null,
    )
    .filter((n) => Number.isFinite(n));
}

async function activeAssignments(email) {
  const rows = await venueDb`
    SELECT sa.venue_id, sa.organisation_id::text AS org, lower(r.name) AS role, sa2.status AS acct
    FROM staff_accounts sa2
    JOIN staff_assignments sa ON sa.staff_account_id = sa2.id
    JOIN roles r ON r.id = sa.role_id
    WHERE lower(sa2.email) = ${email.toLowerCase()}
      AND sa.active = true
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
      AND sa.venue_id IS NOT NULL
    ORDER BY sa.created_at DESC
  `;
  return rows;
}

async function pickForeignVenue(excludeVenueIds, excludeOrgIds) {
  const rows = await venueDb`
    SELECT DISTINCT sa.venue_id, sa.organisation_id::text AS org
    FROM staff_assignments sa
    JOIN venues v ON v.id = sa.venue_id
    WHERE sa.venue_id IS NOT NULL
      AND v.deleted_at IS NULL
    ORDER BY sa.venue_id
    LIMIT 50
  `;
  return rows.find(
    (r) => !excludeVenueIds.has(Number(r.venue_id)) && !excludeOrgIds.has(String(r.org)),
  );
}

async function main() {
  await startEmbeddedApi();

  let healthStatus = 0;
  try {
    const health = await fetch(`${baseUrl}/facilities`);
    healthStatus = health.status;
  } catch (e) {
    record("prereq", "BLOCKED", {
      reason: "API unreachable",
      base: baseUrl.replace(/^(https?:\/\/[^/]+).*/, "$1"),
      message: e instanceof Error ? e.message : "fetch failed",
    });
    throw new Error("Embedded API unreachable");
  }
  // Unauthenticated 401/403 means the route is mounted and reachable.
  if (healthStatus !== 401 && healthStatus !== 403 && healthStatus !== 404) {
    record("prereq", "INFO", { apiProbeStatus: healthStatus });
  }

  // Discover topology (ids only)
  const staffAsg = await activeAssignments(STAFF_EMAIL);
  const ownerAsg = await activeAssignments(OWNER_EMAIL);
  const managerAsg = await activeAssignments(MANAGER_EMAIL);

  const staffVenue = staffAsg.find((a) => a.role === "staff")?.venue_id ?? staffAsg[0]?.venue_id;
  const ownerVenue = ownerAsg.find(
    (a) => a.role === "owner" || a.role === "organisation owner",
  )?.venue_id;
  const ownerOrg = ownerAsg.find((a) => a.role === "owner" || a.role === "organisation owner")?.org;
  const managerAcct = managerAsg[0]?.acct;

  record("topology", "INFO", {
    staffActiveVenues: staffAsg.map((a) => a.venue_id),
    ownerActiveVenues: ownerAsg.map((a) => a.venue_id),
    managerActiveVenues: managerAsg.map((a) => a.venue_id),
    managerAccountStatus: managerAcct || null,
  });

  let staffTok;
  let ownerTok;
  try {
    staffTok = await idTokenForEmail(STAFF_EMAIL);
    ownerTok = await idTokenForEmail(OWNER_EMAIL);
  } catch (err) {
    record("prereq", "BLOCKED", { reason: "token_mint_failed", message: err.message });
    throw new Error("Synthetic Firebase token mint failed");
  }

  // 1) Assigned staff access
  if (staffVenue == null) {
    record("assigned_staff_access", "BLOCKED", { reason: "no active staff venue assignment" });
  } else {
    const res = await apiGet("/facilities", { token: staffTok.idToken, venueId: staffVenue });
    const ids = facilityVenueIds(res.json);
    const isolated = ids.every((id) => id === Number(staffVenue));
    const pass = res.status === 200 && (ids.length === 0 || isolated);
    record("assigned_staff_access", pass ? "PASS" : "FAIL", {
      http: res.status,
      facilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : null,
      venueIdsIsolated: isolated,
      error: res.json?.error || null,
    });
  }

  // Foreign venue for denial cases
  const excludeVenues = new Set(
    [...staffAsg, ...ownerAsg, ...managerAsg].map((a) => Number(a.venue_id)).filter(Boolean),
  );
  const excludeOrgs = new Set(
    [...staffAsg, ...ownerAsg, ...managerAsg].map((a) => String(a.org)).filter(Boolean),
  );
  // Also exclude all venues staff/owner can access
  for (const a of staffAsg) excludeVenues.add(Number(a.venue_id));
  for (const a of ownerAsg) excludeVenues.add(Number(a.venue_id));

  const foreign = await pickForeignVenue(excludeVenues, excludeOrgs);
  // Prefer any venue staff is not assigned to (may still be same universe)
  let unassignedVenue = foreign?.venue_id;
  if (unassignedVenue == null) {
    const candidates = await venueDb`
      SELECT v.id
      FROM venues v
      WHERE v.deleted_at IS NULL
        AND v.id <> ${staffVenue || -1}
      ORDER BY v.id
      LIMIT 20
    `;
    unassignedVenue =
      candidates.find((c) => !excludeVenues.has(Number(c.id)))?.id ?? candidates[0]?.id;
  }

  // 2) Unassigned staff denial
  if (unassignedVenue == null) {
    record("unassigned_staff_denial", "BLOCKED", { reason: "no alternate venue id available" });
  } else {
    const res = await apiGet("/facilities", { token: staffTok.idToken, venueId: unassignedVenue });
    const denied = res.status === 404 || res.status === 403;
    const noLeak = !Array.isArray(res.json?.facilities) || res.json.facilities.length === 0;
    record("unassigned_staff_denial", denied && noLeak ? "PASS" : "FAIL", {
      http: res.status,
      error: res.json?.error || null,
      leakedFacilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : 0,
      requestedVenue: Number(unassignedVenue),
    });
  }

  // 3) Unassigned manager denial
  if (managerAcct === "inactive" || managerAsg.length === 0) {
    record("unassigned_manager_denial", "BLOCKED", {
      reason: "no active manager account with firebase session",
      managerAccountStatus: managerAcct || "missing",
    });
  } else if (unassignedVenue == null) {
    record("unassigned_manager_denial", "BLOCKED", { reason: "no alternate venue id" });
  } else {
    try {
      const mgrTok = await idTokenForEmail(MANAGER_EMAIL);
      const res = await apiGet("/facilities", { token: mgrTok.idToken, venueId: unassignedVenue });
      const denied = res.status === 404 || res.status === 403;
      const noLeak = !Array.isArray(res.json?.facilities) || res.json.facilities.length === 0;
      record("unassigned_manager_denial", denied && noLeak ? "PASS" : "FAIL", {
        http: res.status,
        error: res.json?.error || null,
        leakedFacilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : 0,
      });
    } catch (err) {
      record("unassigned_manager_denial", "BLOCKED", { reason: err.message });
    }
  }

  // 4) Same-org owner access (assigned or org-verified)
  if (ownerVenue == null) {
    record("owner_same_org_access", "BLOCKED", { reason: "no active owner venue" });
  } else {
    const res = await apiGet("/facilities", { token: ownerTok.idToken, venueId: ownerVenue });
    const ids = facilityVenueIds(res.json);
    const isolated = ids.every((id) => id === Number(ownerVenue));
    const pass = res.status === 200 && (ids.length === 0 || isolated);
    // Note: org-wide without personal assignment needs a second venue in same org (not present).
    const orgVenues = ownerOrg
      ? await venueDb`
          SELECT DISTINCT venue_id FROM staff_assignments
          WHERE organisation_id = ${ownerOrg} AND venue_id IS NOT NULL
        `
      : [];
    record("owner_same_org_access", pass ? "PASS" : "FAIL", {
      http: res.status,
      facilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : null,
      venueIdsIsolated: isolated,
      orgVenueCount: orgVenues.length,
      orgWideWithoutPersonalAssignment:
        orgVenues.length > 1 ? "fixture_available" : "NOT_TESTED — org has only one linked venue",
    });
  }

  // 5) Cross-organisation owner denial
  if (ownerVenue == null || unassignedVenue == null) {
    record("cross_org_owner_denial", "BLOCKED", { reason: "missing owner or foreign venue" });
  } else {
    // Ensure foreign venue is not in owner's org
    const ownerOrgVenueSet = new Set(
      (
        await venueDb`
          SELECT DISTINCT venue_id FROM staff_assignments
          WHERE organisation_id = ${ownerOrg} AND venue_id IS NOT NULL
        `
      ).map((r) => Number(r.venue_id)),
    );
    let crossVenue = Number(unassignedVenue);
    if (ownerOrgVenueSet.has(crossVenue)) {
      const alt = await pickForeignVenue(
        new Set([Number(ownerVenue)]),
        new Set([String(ownerOrg)]),
      );
      crossVenue = alt?.venue_id ?? null;
    }
    if (crossVenue == null) {
      record("cross_org_owner_denial", "BLOCKED", { reason: "no cross-org venue fixture" });
    } else {
      const res = await apiGet("/facilities", { token: ownerTok.idToken, venueId: crossVenue });
      const denied = res.status === 404 || res.status === 403;
      const noLeak = !Array.isArray(res.json?.facilities) || res.json.facilities.length === 0;
      record("cross_org_owner_denial", denied && noLeak ? "PASS" : "FAIL", {
        http: res.status,
        error: res.json?.error || null,
        leakedFacilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : 0,
        requestedVenue: Number(crossVenue),
      });
    }
  }

  // 6) Revoked/ended assignment denial — requires this run's synthetic fixture (read-only)
  const endedOnly = await venueDb`
    SELECT sa2.email, sa.venue_id
    FROM staff_assignments sa
    JOIN staff_accounts sa2 ON sa2.id = sa.staff_account_id
    WHERE lower(sa2.email) = ${ENDED_STAFF_EMAIL.toLowerCase()}
      AND (sa.active = false OR (sa.ends_at IS NOT NULL AND sa.ends_at <= NOW()))
      AND sa.venue_id IS NOT NULL
      AND sa2.firebase_uid IS NOT NULL
      AND sa2.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM staff_assignments x
        WHERE x.staff_account_id = sa.staff_account_id
          AND x.venue_id = sa.venue_id
          AND x.active = true
          AND (x.ends_at IS NULL OR x.ends_at > NOW())
      )
    LIMIT 1
  `;
  if (!endedOnly[0]) {
    record("ended_assignment_denial", "BLOCKED", {
      reason:
        "run-scoped synthetic ended-assignment fixture is missing (refusing to use existing accounts)",
    });
  } else {
    const tok = await idTokenForEmail(endedOnly[0].email);
    const res = await apiGet("/facilities", {
      token: tok.idToken,
      venueId: endedOnly[0].venue_id,
    });
    const denied = res.status === 404 || res.status === 403;
    const noLeak = !Array.isArray(res.json?.facilities) || res.json.facilities.length === 0;
    record("ended_assignment_denial", denied && noLeak ? "PASS" : "FAIL", {
      http: res.status,
      error: res.json?.error || null,
      leakedFacilityCount: Array.isArray(res.json?.facilities) ? res.json.facilities.length : 0,
    });
  }

  // 7) Malformed x-venue-id
  const malformed = await apiGet("/facilities", { token: staffTok.idToken, venueId: "abc" });
  const malformedDenied = malformed.status === 404 || malformed.status === 403;
  const malformedNoLeak =
    !Array.isArray(malformed.json?.facilities) || malformed.json.facilities.length === 0;
  record("malformed_x_venue_id", malformedDenied && malformedNoLeak ? "PASS" : "FAIL", {
    http: malformed.status,
    error: malformed.json?.error || null,
    leakedFacilityCount: Array.isArray(malformed.json?.facilities)
      ? malformed.json.facilities.length
      : 0,
  });

  const summary = {
    PASS: results.filter((r) => r.status === "PASS").length,
    FAIL: results.filter((r) => r.status === "FAIL").length,
    BLOCKED: results.filter((r) => r.status === "BLOCKED").length,
    INFO: results.filter((r) => r.status === "INFO").length,
  };
  console.log(JSON.stringify({ summary }));
  if (summary.FAIL > 0) throw new Error("One or more cross-venue assertions failed");
  if (summary.PASS === 0) throw new Error("No cross-venue assertion was exercised");
}

async function run() {
  try {
    await main();
  } catch (err) {
    console.log(JSON.stringify({ fatal: err.message }));
    process.exitCode = 2;
  } finally {
    await stopEmbeddedApi();
  }
}

run().catch((err) => {
  console.log(JSON.stringify({ cleanupFatal: err.message }));
  process.exitCode = 2;
});

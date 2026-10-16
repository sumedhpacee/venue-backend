/**
 * Read-only VenueOS operate-flow DB verification.
 * Uses NEW_VENUE_DB_URL only (via venueDb). Never prints credentials.
 *
 * Usage: node scripts/verify-venueos-operate-db.mjs
 * Optional HTTP: VENUEOS_VERIFY_ID_TOKEN=... VENUEOS_VERIFY_API_BASE=http://localhost:5001/api/v1/venue-dashboard
 */

import { createRequire } from "module";
import { pathToFileURL } from "url";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "..");

// Load dotenv before importing venueDb (venueDb also calls dotenv.config)
const require = createRequire(import.meta.url);
require("dotenv").config({ path: path.join(backendRoot, ".env") });

function sanitizeError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return msg
    .replace(/postgresql:\/\/[^\s"'`]+/gi, "[REDACTED_URL]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 400);
}

function hostFingerprint(hostname) {
  // e.g. ep-patient-lake-xxxxx-pooler.ap-southeast-1.aws.neon.tech → patient-lake / region only
  const m = hostname.match(/(patient-lake|late-heart|lucky-leaf)[^.]*\.([a-z0-9-]+)\./i);
  if (m) return `${m[1]}… (${m[2]})`;
  if (hostname.includes("patient-lake")) return "patient-lake…";
  return hostname.replace(/[a-f0-9]{8,}/gi, "…");
}

function guardUrl() {
  const url = process.env.NEW_VENUE_DB_URL;
  if (!url) {
    return { ok: false, reason: "NEW_VENUE_DB_URL is missing" };
  }
  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return { ok: false, reason: "NEW_VENUE_DB_URL is not a valid URL" };
  }
  if (hostname.includes("late-heart") || hostname.includes("lucky-leaf")) {
    return { ok: false, reason: `Refused host fingerprint: ${hostFingerprint(hostname)}` };
  }
  if (!hostname.includes("patient-lake")) {
    return { ok: false, reason: `Host is not patient-lake: ${hostFingerprint(hostname)}` };
  }
  return { ok: true, hostname };
}

const report = {
  connectivity: { status: "FAIL" },
  schema: {},
  venue: null,
  samples: {},
  http: {},
  contracts: {},
};

async function main() {
  const guard = guardUrl();
  if (!guard.ok) {
    report.connectivity = {
      status: "FAIL",
      guard: "FAIL",
      reason: guard.reason,
    };
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }

  report.connectivity.guard = "PASS";
  report.connectivity.hostFingerprint = hostFingerprint(guard.hostname);

  // Dynamic import after guard — venueDb constructor still reads env but we already validated
  const { venueDb } = await import(
    pathToFileURL(path.join(backendRoot, "src/config/db-venue.js")).href
  );

  try {
    const rows = await venueDb`SELECT 1 AS ok, current_database() AS db`;
    const row = rows[0] || {};
    report.connectivity.select1 = Number(row.ok) === 1;
    report.connectivity.database = row.db ?? null;
    report.connectivity.status =
      report.connectivity.select1 && report.connectivity.database ? "PASS" : "FAIL";
  } catch (err) {
    report.connectivity.status = "FAIL";
    report.connectivity.error = sanitizeError(err);
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }

  if (report.connectivity.status !== "PASS") {
    console.log(JSON.stringify(report, null, 2));
    process.exit(1);
  }

  // Phase 2 — schema
  const requiredTables = [
    "venues",
    "venue_sports",
    "sports",
    "facilities",
    "membership_plans",
    "memberships",
    "guest_customers",
    "users",
    "bookings",
    "venue_customers",
    "academies",
    "academy_batches",
    "academy_roster",
    "staff_accounts",
    "events",
    "event_registrations",
  ];

  const existing = await venueDb`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name = ANY(${requiredTables})
  `;
  const existingSet = new Set(existing.map((r) => r.table_name));
  for (const t of requiredTables) {
    report.schema[t] = { exists: existingSet.has(t) };
  }

  // Required columns used by services (spot-check)
  const columnChecks = [
    ["facilities", ["id", "venue_id", "name", "sport_id", "status", "description"]],
    ["venue_sports", ["venue_id", "sport_id"]],
    ["sports", ["id", "name"]],
    ["membership_plans", ["id", "venue_id", "name", "price", "duration_days", "status"]],
    ["memberships", ["id", "membership_plan_id", "user_id", "guest_customer_id", "start_date", "end_date", "status"]],
    ["academies", ["id", "venue_id", "name", "sport_id", "status"]],
    ["academy_batches", ["id", "academy_id", "name", "coach_staff_id", "days", "start_time", "end_time", "capacity", "fee", "status"]],
    ["academy_roster", ["id", "batch_id", "user_id", "guest_customer_id", "left_at"]],
    ["events", ["id", "venue_id", "sport_id", "name", "event_type", "capacity", "revenue", "status"]],
    ["event_registrations", ["id", "event_id"]],
  ];

  for (const [table, cols] of columnChecks) {
    if (!report.schema[table]?.exists) {
      report.schema[table] = { ...(report.schema[table] || {}), exists: false, missingColumns: cols };
      continue;
    }
    const found = await venueDb`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = ${table}
        AND column_name = ANY(${cols})
    `;
    const foundSet = new Set(found.map((r) => r.column_name));
    const missing = cols.filter((c) => !foundSet.has(c));
    report.schema[table].missingColumns = missing;
    report.schema[table].columnsOk = missing.length === 0;
  }

  // Event schedule columns (known gap check)
  if (report.schema.events?.exists) {
    const sched = await venueDb`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'events'
        AND column_name = ANY(${["starts_at", "ends_at", "event_date", "start_time", "end_time"]})
    `;
    report.schema.events.scheduleColumns = sched.map((r) => r.column_name);
  }

  // Pick a venue
  const venues = await venueDb`
    SELECT id, name
    FROM venues
    ORDER BY created_at DESC NULLS LAST
    LIMIT 5
  `;
  if (!venues.length) {
    report.venue = { status: "FAIL", reason: "No venues found" };
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  const venue = venues[0];
  const venueId = venue.id;
  report.venue = {
    status: "PASS",
    id: String(venueId),
    name: typeof venue.name === "string" ? venue.name.slice(0, 40) : null,
    candidatesChecked: venues.length,
  };

  // Sample counts (no PII)
  const [
    sportsCount,
    facCount,
    planCount,
    memCount,
    guestCount,
    acadCount,
    batchCount,
    rosterCount,
    eventCount,
    regCount,
  ] = await Promise.all([
    venueDb`SELECT COUNT(*)::int AS n FROM venue_sports WHERE venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM facilities WHERE venue_id = ${venueId} AND (status IS DISTINCT FROM 'archived')`,
    venueDb`SELECT COUNT(*)::int AS n FROM membership_plans WHERE venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM memberships m
            JOIN membership_plans p ON p.id = m.membership_plan_id
            WHERE p.venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM guest_customers WHERE venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM academies WHERE venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM academy_batches b
            JOIN academies a ON a.id = b.academy_id WHERE a.venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM academy_roster r
            JOIN academy_batches b ON b.id = r.batch_id
            JOIN academies a ON a.id = b.academy_id
            WHERE a.venue_id = ${venueId} AND r.left_at IS NULL`,
    venueDb`SELECT COUNT(*)::int AS n FROM events WHERE venue_id = ${venueId}`,
    venueDb`SELECT COUNT(*)::int AS n FROM event_registrations er
            JOIN events e ON e.id = er.event_id WHERE e.venue_id = ${venueId}`,
  ]);

  report.samples = {
    venueSports: sportsCount[0]?.n ?? 0,
    facilities: facCount[0]?.n ?? 0,
    membershipPlans: planCount[0]?.n ?? 0,
    memberships: memCount[0]?.n ?? 0,
    guestCustomers: guestCount[0]?.n ?? 0,
    academies: acadCount[0]?.n ?? 0,
    academyBatches: batchCount[0]?.n ?? 0,
    activeRosterMembers: rosterCount[0]?.n ?? 0,
    events: eventCount[0]?.n ?? 0,
    eventRegistrations: regCount[0]?.n ?? 0,
  };

  // Contract samples (field names only / types)
  const venueSportsSample = await venueDb`
    SELECT s.id, s.name
    FROM venue_sports vs
    JOIN sports s ON s.id = vs.sport_id
    WHERE vs.venue_id = ${venueId}
    LIMIT 3
  `;
  report.contracts.venueSports = {
    keys: ["id", "name"],
    sampleTypes: venueSportsSample[0]
      ? {
          id: typeof venueSportsSample[0].id,
          name: typeof venueSportsSample[0].name,
          idIsNumeric: Number.isFinite(Number(venueSportsSample[0].id)),
        }
      : null,
    count: report.samples.venueSports,
  };

  const facSample = await venueDb`
    SELECT id, name, sport_id, status, description
    FROM facilities
    WHERE venue_id = ${venueId}
    LIMIT 1
  `;
  report.contracts.facilitiesList = {
    dbColumns: ["id", "name", "sport_id", "status", "description"],
    hasSportNameColumn: false,
    note: "Service returns sportId, not sportName — FE may show Multi-sport label",
    rowPresent: Boolean(facSample[0]),
  };

  const planSample = await venueDb`
    SELECT id, name, price, duration_days, status
    FROM membership_plans
    WHERE venue_id = ${venueId}
    LIMIT 1
  `;
  report.contracts.membershipPlans = {
    dbColumns: ["id", "name", "price", "duration_days", "status"],
    serviceCamel: ["id", "name", "price", "durationDays", "status"],
    rowPresent: Boolean(planSample[0]),
  };

  const batchSample = await venueDb`
    SELECT b.id AS batch_id, b.academy_id, b.name, a.id AS academy_id
    FROM academy_batches b
    JOIN academies a ON a.id = b.academy_id
    WHERE a.venue_id = ${venueId}
    LIMIT 1
  `;
  report.contracts.academies = {
    batchIdDistinctFromAcademyId: batchSample[0]
      ? String(batchSample[0].batch_id) !== String(batchSample[0].academy_id)
      : null,
    listReturnsSportName: false,
    listReturnsRosterCount: false,
    note: "Roster endpoints key on batch_id; FE must not use academy id",
    rowPresent: Boolean(batchSample[0]),
  };

  const eventSample = await venueDb`
    SELECT id, sport_id, name, event_type, capacity, revenue, status, created_at
    FROM events
    WHERE venue_id = ${venueId}
    LIMIT 1
  `;
  report.contracts.events = {
    dbColumns: ["id", "sport_id", "name", "event_type", "capacity", "revenue", "status", "created_at"],
    scheduleColumns: report.schema.events?.scheduleColumns ?? [],
    rowPresent: Boolean(eventSample[0]),
  };

  // Optional HTTP
  const token = process.env.VENUEOS_VERIFY_ID_TOKEN;
  const apiBase =
    process.env.VENUEOS_VERIFY_API_BASE ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://localhost:5001/api/v1/venue-dashboard";

  if (!token) {
    report.http = { status: "NOT TESTED — TOKEN UNAVAILABLE" };
  } else {
    const paths = [
      "/venue",
      "/facilities",
      "/memberships/plans",
      "/customers?limit=50",
      "/memberships",
      "/academies",
      "/events",
    ];
    report.http = { apiBaseHost: (() => {
      try {
        return new URL(apiBase).host;
      } catch {
        return "invalid-base";
      }
    })(), results: {} };

    let firstAcademyId = null;
    let firstBatchId = null;

    for (const p of paths) {
      try {
        const res = await fetch(`${apiBase}${p}`, {
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        });
        let json = null;
        let parseOk = false;
        try {
          json = await res.json();
          parseOk = true;
        } catch {
          parseOk = false;
        }
        const shape = json && typeof json === "object" ? Object.keys(json).slice(0, 12) : [];
        report.http.results[p] = {
          status: res.status,
          json: parseOk,
          topLevelKeys: shape,
        };
        if (p === "/venue" && parseOk) {
          const sports = json?.venue?.sports;
          report.http.results[p].sportsIsArray = Array.isArray(sports);
          report.http.results[p].sportsCount = Array.isArray(sports) ? sports.length : null;
          if (Array.isArray(sports) && sports[0]) {
            report.http.results[p].sport0Keys = Object.keys(sports[0]);
          }
        }
        if (p === "/academies" && parseOk && Array.isArray(json?.academies) && json.academies[0]?.id) {
          firstAcademyId = String(json.academies[0].id);
        }
      } catch (err) {
        report.http.results[p] = { status: "ERROR", error: sanitizeError(err) };
      }
    }

    if (firstAcademyId) {
      const bp = `/academies/${firstAcademyId}/batches`;
      try {
        const res = await fetch(`${apiBase}${bp}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => null);
        report.http.results[bp] = {
          status: res.status,
          json: Boolean(json),
          topLevelKeys: json ? Object.keys(json).slice(0, 12) : [],
          batchCount: Array.isArray(json?.batches) ? json.batches.length : null,
        };
        if (Array.isArray(json?.batches) && json.batches[0]?.id) {
          firstBatchId = String(json.batches[0].id);
        }
      } catch (err) {
        report.http.results[bp] = { status: "ERROR", error: sanitizeError(err) };
      }
    }

    if (firstBatchId) {
      const rp = `/academy-batches/${firstBatchId}/roster`;
      try {
        const res = await fetch(`${apiBase}${rp}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json().catch(() => null);
        report.http.results[rp] = {
          status: res.status,
          json: Boolean(json),
          topLevelKeys: json ? Object.keys(json).slice(0, 12) : [],
          rosterCount: Array.isArray(json?.roster) ? json.roster.length : null,
          member0Keys:
            Array.isArray(json?.roster) && json.roster[0]
              ? Object.keys(json.roster[0])
              : null,
        };
      } catch (err) {
        report.http.results[rp] = { status: "ERROR", error: sanitizeError(err) };
      }
    }
  }

  // Module matrix helpers
  const schemaPass = (tables) =>
    tables.every((t) => report.schema[t]?.exists && report.schema[t]?.columnsOk !== false);

  report.matrix = {
    Facilities: {
      databaseSchema: schemaPass(["venues", "venue_sports", "sports", "facilities"]) ? "PASS" : "FAIL",
      readApi: report.http?.results?.["/facilities"]
        ? report.http.results["/facilities"].status === 200
          ? "PASS"
          : `FAIL (${report.http.results["/facilities"].status})`
        : "NOT TESTED",
      writeApi: "NOT TESTED",
    },
    Memberships: {
      databaseSchema: schemaPass(["membership_plans", "memberships", "guest_customers"]) ? "PASS" : "FAIL",
      readApi:
        report.http?.results?.["/memberships/plans"] && report.http?.results?.["/customers?limit=50"]
          ? report.http.results["/memberships/plans"].status === 200 &&
            report.http.results["/customers?limit=50"].status === 200
            ? "PASS"
            : "FAIL"
          : "NOT TESTED",
      writeApi: "NOT TESTED",
    },
    Academies: {
      databaseSchema: schemaPass(["academies", "academy_batches", "academy_roster", "staff_accounts"])
        ? "PASS"
        : "FAIL",
      readApi: report.http?.results?.["/academies"]
        ? report.http.results["/academies"].status === 200
          ? "PASS"
          : `FAIL (${report.http.results["/academies"].status})`
        : "NOT TESTED",
      writeApi: "NOT TESTED",
    },
    Events: {
      databaseSchema: schemaPass(["events", "event_registrations", "sports", "venue_sports"])
        ? "PASS"
        : "FAIL",
      readApi: report.http?.results?.["/events"]
        ? report.http.results["/events"].status === 200
          ? "PASS"
          : `FAIL (${report.http.results["/events"].status})`
        : "NOT TESTED",
      writeApi: "NOT TESTED",
    },
  };

  // DB-level read verification (independent of HTTP token)
  report.dbReads = {
    Facilities: report.samples.venueSports >= 0 && report.schema.facilities?.exists ? "PASS" : "FAIL",
    Memberships: report.schema.membership_plans?.exists ? "PASS" : "FAIL",
    Academies: report.schema.academy_batches?.exists ? "PASS" : "FAIL",
    Events: report.schema.events?.exists ? "PASS" : "FAIL",
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.log(
    JSON.stringify(
      {
        connectivity: { status: "FAIL", error: sanitizeError(err) },
      },
      null,
      2,
    ),
  );
  process.exit(1);
});

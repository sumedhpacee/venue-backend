/**
 * Apply a single VenueOS SQL migration to NEW_VENUE_DB_URL only.
 *
 * Usage:
 *   node scripts/run-venue-migration.js 044_venueos_finalized_rules.sql
 *
 * Safety:
 * - Requires NEW_VENUE_DB_URL
 * - Refuses late-heart (PACEE) and lucky-leaf (old VenueOS)
 * - Refuses if target fingerprint matches DATABASE_URL or VENUE_DATABASE_URL
 * - Never uses DATABASE_URL for writes
 */
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config();

const fileArg = process.argv[2];
if (!fileArg) {
  console.error("Usage: node scripts/run-venue-migration.js <venue-migration-file.sql>");
  process.exit(1);
}

function fingerprint(url) {
  if (!url) return null;
  const u = new URL(url);
  return `${u.hostname}|${u.pathname.replace(/^\//, "").split("?")[0]}`;
}

function hostOf(url) {
  return new URL(url).hostname;
}

const targetUrl = process.env.NEW_VENUE_DB_URL;
if (!targetUrl) {
  console.error("Error: NEW_VENUE_DB_URL is not set.");
  process.exit(1);
}

const paceeFp = fingerprint(process.env.DATABASE_URL);
const oldVenueFp = fingerprint(process.env.VENUE_DATABASE_URL);
const targetFp = fingerprint(targetUrl);
const targetHost = hostOf(targetUrl);

if (targetHost.includes("late-heart")) {
  console.error("REFUSING: NEW_VENUE_DB_URL host looks like PACEE (late-heart).");
  process.exit(2);
}
if (targetHost.includes("lucky-leaf")) {
  console.error("REFUSING: NEW_VENUE_DB_URL host looks like old VenueOS (lucky-leaf).");
  process.exit(2);
}
if (paceeFp && targetFp === paceeFp) {
  console.error("REFUSING: NEW_VENUE_DB_URL equals DATABASE_URL.");
  process.exit(2);
}
if (oldVenueFp && targetFp === oldVenueFp) {
  console.error("REFUSING: NEW_VENUE_DB_URL equals VENUE_DATABASE_URL.");
  process.exit(2);
}
if (!targetHost.includes("patient-lake")) {
  console.error(
    "REFUSING: NEW_VENUE_DB_URL host is not the expected patient-lake VenueOS database.",
  );
  process.exit(2);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const sqlPath = join(__dirname, "migrations", "venue", fileArg);
const sql = readFileSync(sqlPath, "utf8");

const { Client } = pg;
const client = new Client({
  connectionString: targetUrl,
  ssl: { rejectUnauthorized: false },
});

await client.connect();

const pre = await client.query(`
  SELECT
    (SELECT is_nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name='facilities' AND column_name='status') AS facilities_status_nullable,
    (SELECT count(*)::int FROM information_schema.columns
      WHERE table_schema='public' AND table_name='pricing_rules' AND column_name='status') AS pricing_status_exists,
    (SELECT count(*)::int FROM facilities) AS facilities_n,
    (SELECT count(*)::int FROM pricing_rules) AS pricing_n,
    (SELECT count(*)::int FROM pg_constraint
      WHERE conname='excl_facility_allocations_active_no_overlap') AS excl_exists
`);
const p = pre.rows[0];
console.log("preflight", {
  host: targetHost,
  facilities_status_nullable: p.facilities_status_nullable,
  pricing_status_exists: Number(p.pricing_status_exists) > 0,
  facilities_n: p.facilities_n,
  pricing_n: p.pricing_n,
  excl_exists: Number(p.excl_exists) > 0,
});

if (Number(p.excl_exists) < 1) {
  console.error("ABORT: excl_facility_allocations_active_no_overlap missing.");
  await client.end();
  process.exit(3);
}
if (p.facilities_n > 0 && p.facilities_status_nullable === "YES") {
  const bad = await client.query(`
    SELECT count(*)::int AS n FROM facilities
    WHERE status IS NULL OR status NOT IN ('active','inactive','archived')
  `);
  if (bad.rows[0].n > 0) {
    console.error("ABORT: facilities has null/invalid status rows; refusing to tighten.");
    await client.end();
    process.exit(3);
  }
}
if (Number(p.pricing_status_exists) > 0) {
  const st = await client.query(`
    SELECT data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pricing_rules' AND column_name='status'
  `);
  console.log("pricing_rules.status already present", st.rows[0]);
}

await client.query("BEGIN");
try {
  await client.query(sql);
  await client.query("COMMIT");
  console.log(`applied ${fileArg}`);
} catch (err) {
  await client.query("ROLLBACK");
  console.error("APPLY_FAILED", err.message);
  await client.end();
  process.exit(5);
}

await client.end();

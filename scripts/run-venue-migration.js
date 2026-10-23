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
import { basename, join, dirname } from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { assertVenueWriteTarget } from "../src/config/venue-db-safety.js";

dotenv.config();

const fileArg = process.argv[2];
if (!fileArg) {
  console.error("Usage: node scripts/run-venue-migration.js <venue-migration-file.sql>");
  process.exit(1);
}
if (basename(fileArg) !== fileArg || !/^\d{3}_[a-z0-9_-]+\.sql$/.test(fileArg)) {
  console.error("REFUSING: migration must be a filename from scripts/migrations/venue");
  process.exit(1);
}

let target;
try {
  target = assertVenueWriteTarget(process.env, {
    operation: "VenueOS migration",
    optInEnv: "VENUEOS_MIGRATION_OK",
  });
} catch (err) {
  console.error(`REFUSING: ${err.message}`);
  process.exit(2);
}
const targetUrl = target.url;
const targetHost = target.identity.host;

const __dirname = dirname(fileURLToPath(import.meta.url));
const sqlPath = join(__dirname, "migrations", "venue", fileArg);
const sql = readFileSync(sqlPath, "utf8");

const { default: pg } = await import("pg");
const { Client } = pg;
const client = new Client({
  connectionString: targetUrl,
  ssl: target.identity.local ? undefined : { rejectUnauthorized: false },
});

await client.connect();
console.log("preflight", {
  host: targetHost,
  database: target.identity.database,
  migration: fileArg,
});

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

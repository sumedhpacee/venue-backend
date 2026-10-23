/**
 * Encrypt legacy plaintext VenueOS bank-account values in one transaction.
 *
 * This script is intentionally opt-in and must never be run against a protected
 * database. It prints only database identity and row counts, never account data.
 *
 * Usage (verified non-production database only):
 *   VENUEOS_BANK_BACKFILL_OK=true \
 *   VENUEOS_ALLOWED_DB_HOST=... \
 *   VENUEOS_ALLOWED_DB_NAME=... \
 *   VENUE_BANK_ENCRYPTION_KEY=... \
 *   node scripts/backfill-venue-bank-accounts.js --apply
 */
import dotenv from "dotenv";
import { assertVenueWriteTarget } from "../src/config/venue-db-safety.js";
import {
  decryptBankAccountNumber,
  describeStoredBankAccount,
  encryptBankAccountNumber,
} from "../src/pacee-venue/services/venue-bank-crypto.js";

dotenv.config();

if (!process.argv.includes("--apply")) {
  console.error("REFUSING: pass --apply after verifying an authorized non-production database");
  process.exit(2);
}

let target;
try {
  target = assertVenueWriteTarget(process.env, {
    operation: "VenueOS bank-account backfill",
    optInEnv: "VENUEOS_BANK_BACKFILL_OK",
  });
} catch (error) {
  console.error(`REFUSING: ${error.message}`);
  process.exit(2);
}

const { default: pg } = await import("pg");
const { Client } = pg;
const client = new Client({
  connectionString: target.url,
  ssl: target.identity.local ? undefined : { rejectUnauthorized: false },
});

await client.connect();
await client.query("BEGIN");
try {
  const result = await client.query(`
    SELECT id, account_number_encrypted
    FROM venue_bank_accounts
    ORDER BY id
    FOR UPDATE
  `);
  const plaintextRows = result.rows.filter(
    (row) => describeStoredBankAccount(row.account_number_encrypted).state === "legacy_plaintext",
  );
  const invalidRows = result.rows.filter((row) => {
    const state = describeStoredBankAccount(row.account_number_encrypted).state;
    return state === "invalid" || state === "missing" || state === "encrypted_legacy_format";
  });

  if (invalidRows.length > 0) {
    throw new Error(`refusing to backfill ${invalidRows.length} unrecognized or legacy rows`);
  }

  for (const row of plaintextRows) {
    const encrypted = encryptBankAccountNumber(row.account_number_encrypted);
    // Verify reversibility before replacing the locked row.
    if (decryptBankAccountNumber(encrypted) !== row.account_number_encrypted.replace(/\s/g, "")) {
      throw new Error("encrypted account failed round-trip verification");
    }
    await client.query(
      "UPDATE venue_bank_accounts SET account_number_encrypted = $1, updated_at = NOW() WHERE id = $2",
      [encrypted, row.id],
    );
  }

  await client.query("COMMIT");
  console.log("VenueOS bank-account backfill complete", {
    host: target.identity.host,
    database: target.identity.database,
    inspected: result.rows.length,
    encrypted: plaintextRows.length,
  });
} catch (error) {
  await client.query("ROLLBACK");
  console.error(`BACKFILL_FAILED: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

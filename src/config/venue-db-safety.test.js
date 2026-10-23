import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assertVenueWriteTarget } from "./venue-db-safety.js";

const moduleUrl = pathToFileURL(resolve("src/config/db-venue.js")).href;

const importDbConfig = (overrides = {}) => {
  const cwd = mkdtempSync(join(tmpdir(), "venue-db-config-"));
  const env = { ...process.env, NODE_ENV: "production", ...overrides };
  delete env.NEW_VENUE_DB_URL;
  delete env.VENUE_DATABASE_URL;
  delete env.DATABASE_URL;
  Object.assign(env, overrides);

  try {
    return spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", `await import(${JSON.stringify(moduleUrl)})`],
      { cwd, env, encoding: "utf8", timeout: 5_000 },
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
};

describe("VenueOS database configuration isolation", () => {
  it("fails startup when NEW_VENUE_DB_URL is missing", () => {
    const result = importDbConfig();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NEW_VENUE_DB_URL is required/);
  });

  it("does not accept VENUE_DATABASE_URL as a fallback", () => {
    const result = importDbConfig({
      VENUE_DATABASE_URL: "postgresql://legacy:legacy@127.0.0.1:5432/legacy",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NEW_VENUE_DB_URL is required/);
  });

  it("does not accept DATABASE_URL as a fallback", () => {
    const result = importDbConfig({
      DATABASE_URL: "postgresql://consumer:consumer@127.0.0.1:5432/pacee",
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NEW_VENUE_DB_URL is required/);
  });

  it("rejects NEW_VENUE_DB_URL when it aliases DATABASE_URL", () => {
    const url = "postgresql://user:password@127.0.0.1:5432/shared";
    const result = importDbConfig({ NEW_VENUE_DB_URL: url, DATABASE_URL: url });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /must not target the same database as DATABASE_URL/);
  });
});

describe("VenueOS write-target guard", () => {
  it("rejects every protected host before an operation can start", () => {
    for (const host of [
      "ep-patient-lake.neon.tech",
      "ep-late-heart.neon.tech",
      "ep-lucky-leaf.neon.tech",
    ]) {
      assert.throws(
        () =>
          assertVenueWriteTarget({
            NEW_VENUE_DB_URL: `postgresql://user:secret@${host}/neondb`,
            VENUEOS_WRITE_OK: "true",
            VENUEOS_ALLOWED_DB_HOST: host,
            VENUEOS_ALLOWED_DB_NAME: "neondb",
          }),
        /protected database host/,
      );
    }
  });

  it("requires an operation opt-in even for a loopback test database", () => {
    const env = {
      NEW_VENUE_DB_URL: "postgresql://test:test@127.0.0.1:5455/pacee_test",
    };
    assert.throws(
      () => assertVenueWriteTarget(env, { optInEnv: "VENUEOS_SEED_OK" }),
      /VENUEOS_SEED_OK=true is required/,
    );

    const result = assertVenueWriteTarget(
      { ...env, VENUEOS_SEED_OK: "true" },
      { optInEnv: "VENUEOS_SEED_OK" },
    );
    assert.deepEqual(result.identity, {
      host: "127.0.0.1",
      database: "pacee_test",
      port: "5455",
      local: true,
      protectedTarget: false,
    });
  });

  it("rejects a remote target without an operation-specific opt-in", () => {
    assert.throws(
      () =>
        assertVenueWriteTarget(
          { NEW_VENUE_DB_URL: "postgresql://test:test@ep-safe.neon.tech/venue_test" },
          { optInEnv: "VENUEOS_MIGRATION_OK", operation: "migration" },
        ),
      /VENUEOS_MIGRATION_OK=true is required/,
    );
  });

  it("permits only an exact allowlisted remote host and database", () => {
    const env = {
      NEW_VENUE_DB_URL: "postgresql://test:test@ep-safe.neon.tech/venue_test",
      VENUEOS_MIGRATION_OK: "true",
      VENUEOS_ALLOWED_DB_HOST: "ep-safe.neon.tech",
      VENUEOS_ALLOWED_DB_NAME: "venue_test",
    };
    const result = assertVenueWriteTarget(env, {
      optInEnv: "VENUEOS_MIGRATION_OK",
      operation: "migration",
    });
    assert.equal(result.identity.host, "ep-safe.neon.tech");
    assert.equal(result.identity.database, "venue_test");

    assert.throws(
      () =>
        assertVenueWriteTarget(
          { ...env, VENUEOS_ALLOWED_DB_NAME: "another_database" },
          { optInEnv: "VENUEOS_MIGRATION_OK", operation: "migration" },
        ),
      /does not match the approved target/,
    );
  });
});

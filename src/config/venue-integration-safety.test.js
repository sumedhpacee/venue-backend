import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  assertIntegrationCheck,
  assertVenueIntegrationSafety,
  buildSyntheticIntegrationIdentities,
  runIntegrationCleanupSteps,
  selectRunCreatedIds,
} from "./venue-integration-safety.js";

const localBase = {
  NEW_VENUE_DB_URL: "postgresql://test:test@127.0.0.1:5455/pacee_venue_it",
  VENUEOS_IT_OK: "true",
  VENUEOS_IT_ISOLATED: "true",
  VENUEOS_IT_RUN_ID: "venueos-it-20261023-a1",
  VENUEOS_IT_RECOVERY_REF: "ephemeral-local-db-rebuild",
  FIREBASE_PROJECT_ID: "demo-venueos-it",
  FIREBASE_CLIENT_EMAIL: "firebase-adminsdk-it@demo-venueos-it.iam.gserviceaccount.com",
  FIREBASE_PRIVATE_KEY: "synthetic-emulator-only-key",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  VENUEOS_IT_API_MODE: "embedded",
};

describe("VenueOS integration safety guard", () => {
  it("requires the operation-specific VENUEOS_IT_OK opt-in", () => {
    const env = { ...localBase };
    delete env.VENUEOS_IT_OK;
    assert.throws(() => assertVenueIntegrationSafety(env), /VENUEOS_IT_OK=true is required/);
  });

  it("rejects the known protected VenueOS database", () => {
    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          NEW_VENUE_DB_URL: "postgresql://user:secret@ep-patient-lake-protected.neon.tech/neondb",
          VENUEOS_ALLOWED_DB_HOST: "ep-patient-lake-protected.neon.tech",
          VENUEOS_ALLOWED_DB_NAME: "neondb",
        }),
      /protected database host/,
    );
  });

  it("requires a documented recovery reference before integration writes", () => {
    const env = { ...localBase };
    delete env.VENUEOS_IT_RECOVERY_REF;
    assert.throws(() => assertVenueIntegrationSafety(env), /VENUEOS_IT_RECOVERY_REF/);
  });

  it("requires an explicit assertion that the integration target is isolated", () => {
    const env = { ...localBase };
    delete env.VENUEOS_IT_ISOLATED;
    assert.throws(() => assertVenueIntegrationSafety(env), /VENUEOS_IT_ISOLATED=true/);
  });

  it("rejects the protected Firebase project", () => {
    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          FIREBASE_PROJECT_ID: "pacee-23c4e",
        }),
      /protected Firebase project/,
    );
  });

  it("accepts a Firebase Auth emulator only on a loopback host", () => {
    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          FIREBASE_AUTH_EMULATOR_HOST: "auth.internal.example:9099",
        }),
      /Firebase Auth Emulator must use a loopback host/,
    );
  });

  it("binds the Firebase service-account identity to the approved project", () => {
    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          FIREBASE_CLIENT_EMAIL: "firebase-adminsdk-prod@pacee-23c4e.iam.gserviceaccount.com",
        }),
      /FIREBASE_CLIENT_EMAIL must belong to FIREBASE_PROJECT_ID/,
    );
  });

  it("rejects the known production API and requires an allowlist for other remote APIs", () => {
    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          VENUE_API_BASE: "https://pacee-backend.onrender.com/api/v1/venue-dashboard",
        }),
      /protected API host/,
    );

    assert.throws(
      () =>
        assertVenueIntegrationSafety({
          ...localBase,
          VENUE_API_BASE: "https://venueos-it.example.test/api/v1/venue-dashboard",
        }),
      /VENUEOS_ALLOWED_API_ORIGIN/,
    );
  });

  it("returns a safe local target and synthetic identities", () => {
    const result = assertVenueIntegrationSafety(localBase, {
      requireEmbeddedApi: true,
      requireFirebaseEmulator: true,
    });
    assert.equal(result.database.identity.local, true);
    assert.equal(result.authentication.mode, "emulator");
    assert.equal(result.authentication.projectId, "demo-venueos-it");
    assert.equal(result.api.mode, "embedded");
    assert.deepEqual(result.identities, {
      owner: "owner.venueos-it-20261023-a1@example.invalid",
      manager: "manager.venueos-it-20261023-a1@example.invalid",
      staff: "staff.venueos-it-20261023-a1@example.invalid",
      endedStaff: "ended-staff.venueos-it-20261023-a1@example.invalid",
    });
  });

  it("requires an exact allowlist for a separate remote Firebase project", () => {
    const remote = {
      ...localBase,
      NEW_VENUE_DB_URL: "postgresql://test:test@ep-venueos-it.neon.tech/venue_it",
      VENUEOS_ALLOWED_DB_HOST: "ep-venueos-it.neon.tech",
      VENUEOS_ALLOWED_DB_NAME: "venue_it",
      FIREBASE_PROJECT_ID: "venueos-integration-test",
      FIREBASE_CLIENT_EMAIL:
        "firebase-adminsdk-it@venueos-integration-test.iam.gserviceaccount.com",
      FIREBASE_PRIVATE_KEY: "synthetic-separate-project-key",
      FIREBASE_WEB_API_KEY: "synthetic-separate-project-api-key",
      VENUE_API_BASE: "https://venueos-it.example.test/api/v1/venue-dashboard",
      VENUEOS_ALLOWED_API_ORIGIN: "https://venueos-it.example.test",
    };
    delete remote.FIREBASE_AUTH_EMULATOR_HOST;

    assert.throws(
      () => assertVenueIntegrationSafety(remote),
      /VENUEOS_ALLOWED_FIREBASE_PROJECT_ID/,
    );

    const allowedApiKeyHash = createHash("sha256")
      .update(remote.FIREBASE_WEB_API_KEY)
      .digest("hex");
    const approvedRemote = {
      ...remote,
      VENUEOS_ALLOWED_FIREBASE_PROJECT_ID: "venueos-integration-test",
      VENUEOS_ALLOWED_FIREBASE_CLIENT_EMAIL:
        "firebase-adminsdk-it@venueos-integration-test.iam.gserviceaccount.com",
      VENUEOS_ALLOWED_FIREBASE_WEB_API_KEY_SHA256: allowedApiKeyHash,
    };
    const result = assertVenueIntegrationSafety(approvedRemote);
    assert.equal(result.authentication.mode, "separate-project");

    assert.throws(
      () =>
        assertVenueIntegrationSafety(approvedRemote, {
          requireFirebaseEmulator: true,
        }),
      /Firebase Auth Emulator is required/,
    );
  });

  it("requires an embedded API mode for write-capable HTTP verification", () => {
    const env = { ...localBase };
    delete env.VENUEOS_IT_API_MODE;
    assert.throws(
      () => assertVenueIntegrationSafety(env, { requireEmbeddedApi: true }),
      /VENUEOS_IT_API_MODE=embedded/,
    );

    assert.throws(
      () =>
        assertVenueIntegrationSafety(
          { ...localBase, VENUE_API_BASE: "http://127.0.0.1:5001/api/v1/venue-dashboard" },
          { requireEmbeddedApi: true },
        ),
      /external API base is not allowed/,
    );
  });
});

describe("synthetic VenueOS integration identities", () => {
  it("rejects ambiguous run ids and always uses the reserved invalid domain", () => {
    assert.throws(() => buildSyntheticIntegrationIdentities("latest"), /VENUEOS_IT_RUN_ID/);
    const identities = buildSyntheticIntegrationIdentities("venueos-it-20261023-b2");
    assert.ok(Object.values(identities).every((email) => email.endsWith("@example.invalid")));
    assert.equal(identities.endedStaff, "ended-staff.venueos-it-20261023-b2@example.invalid");
  });
});

describe("integration result and cleanup boundaries", () => {
  it("throws when a live scenario assertion fails", () => {
    assert.doesNotThrow(() => assertIntegrationCheck(true, "allowed"));
    assert.throws(
      () => assertIntegrationCheck(false, "manager unexpectedly granted a permission"),
      /manager unexpectedly granted a permission/,
    );
  });

  it("selects only ids created after the run baseline", () => {
    assert.deepEqual(selectRunCreatedIds(["existing-a", "existing-b"], ["existing-b", "new-c"]), [
      "new-c",
    ]);
  });

  it("continues exact cleanup steps after a failure and reports the aggregate", async () => {
    const calls = [];
    await assert.rejects(
      () =>
        runIntegrationCleanupSteps([
          async () => {
            calls.push("first");
            throw new Error("first cleanup failed");
          },
          async () => {
            calls.push("second");
          },
        ]),
      (error) => error instanceof AggregateError && error.errors.length === 1,
    );
    assert.deepEqual(calls, ["first", "second"]);
  });
});

describe("live integration entry points", () => {
  it("load the Stage 2 guard before database/auth clients and contain no real-person fixtures", () => {
    for (const relativePath of [
      "scripts/e2e-staff-overrides-verify.mjs",
      "scripts/e2e-cross-venue-authz-verify.mjs",
      "scripts/verify-full-db-integration.js",
    ]) {
      const source = readFileSync(resolve(relativePath), "utf8");
      const guardIndex = source.indexOf("assertVenueIntegrationSafety(");
      const databaseImportIndex = source.indexOf('await import("../src/config/db-venue.js")');
      const authImportIndex = source.indexOf('await import("../src/config/firebase-admin.js")');
      assert.ok(guardIndex >= 0, `${relativePath} does not call the Stage 2 guard`);
      assert.ok(
        databaseImportIndex === -1 || guardIndex < databaseImportIndex,
        `${relativePath} imports the database before the Stage 2 guard`,
      );
      assert.ok(
        authImportIndex === -1 || guardIndex < authImportIndex,
        `${relativePath} imports authentication before the Stage 2 guard`,
      );
      assert.doesNotMatch(source, /sumedh\.jaltare|sumedhpacee|standalone-test@example/i);
    }

    const crossVenueSource = readFileSync(
      resolve("scripts/e2e-cross-venue-authz-verify.mjs"),
      "utf8",
    );
    assert.match(crossVenueSource, /requireEmbeddedApi:\s*true/);
    assert.match(crossVenueSource, /requireFirebaseEmulator:\s*true/);
    assert.match(crossVenueSource, /await import\("\.\.\/src\/app\.js"\)/);
    assert.match(crossVenueSource, /safety\.identities\.endedStaff/);
    assert.match(crossVenueSource, /lower\(sa2\.email\)\s*=\s*\$\{ENDED_STAFF_EMAIL/);

    const directDbSource = readFileSync(resolve("scripts/verify-full-db-integration.js"), "utf8");
    assert.match(directDbSource, /async function cleanupCreatedRows/);
    assert.match(directDbSource, /finally\s*\{\s*await cleanupCreatedRows\(\)/);
    assert.match(
      directDbSource,
      /throw new Error\("VenueOS module integration verification failed"\)/,
    );
    assert.doesNotMatch(directDbSource, /process\.exitCode\s*=\s*1/);

    const staffOverrideSource = readFileSync(
      resolve("scripts/e2e-staff-overrides-verify.mjs"),
      "utf8",
    );
    assert.match(staffOverrideSource, /async function cleanupRunScopedOverrides/);
    assert.match(
      staffOverrideSource,
      /finally\s*\{\s*try\s*\{\s*await cleanupRunScopedOverrides\(\)/,
    );
    assert.match(staffOverrideSource, /requireEmbeddedApi:\s*true/);
    assert.match(staffOverrideSource, /requireFirebaseEmulator:\s*true/);
    assert.match(staffOverrideSource, /await import\("\.\.\/src\/app\.js"\)/);
    assert.doesNotMatch(staffOverrideSource, /INSERT INTO staff_assignments/);
    assert.doesNotMatch(staffOverrideSource, /UPDATE staff_assignments/);
    assert.doesNotMatch(staffOverrideSource, /fakeStaff/);
    assert.doesNotMatch(staffOverrideSource, /api\("PATCH", `\/roles/);
    assert.match(staffOverrideSource, /assertCheck\(managerGrant\.status === 403/);
    assert.match(staffOverrideSource, /DELETE FROM audit_events/);
    assert.ok(
      staffOverrideSource.indexOf("baselineCounts.every") <
        staffOverrideSource.indexOf("cleanupAccountIds = runAccountIds"),
      "cleanup must not be armed until the zero-baseline assertion passes",
    );
  });
});

describe("test command isolation", () => {
  it("never lets the all-tests command auto-discover root database scripts", () => {
    const packageJson = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
    assert.notEqual(packageJson.scripts["test:all"].trim(), "node --test");
    assert.match(packageJson.scripts["test:all"], /src\/.*\.test\.js/);
    assert.doesNotMatch(
      packageJson.scripts["test:all"],
      /test-(db|invoices|pricing|create-index)\.js/,
    );
  });

  it("guards every standalone database writer before importing database clients", () => {
    for (const relativePath of [
      "test-create-index.js",
      "test-invoices.js",
      "test-pricing.js",
    ]) {
      const source = readFileSync(resolve(relativePath), "utf8");
      const guardIndex = source.indexOf("assertVenueIntegrationSafety(");
      const databaseImportIndex = source.search(/await import\(\s*["']\.\/src\//);
      assert.ok(guardIndex >= 0, `${relativePath} does not call the integration guard`);
      assert.ok(databaseImportIndex > guardIndex, `${relativePath} imports a writer before the guard`);
      assert.doesNotMatch(
        source,
        /^import .*\.\/src\/(?:config\/db-venue|pacee-venue\/services)\//m,
      );
    }
  });
});

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createReport;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ createReport } = await import("./reports.service.js"));
}

const reporter = "eeee0001-0000-0000-0000-000000000001";
const reported = "eeee0002-0000-0000-0000-000000000002";
const allUserIds = [reporter, reported];

const cleanup = async () => {
  await sql`DELETE FROM user_reports WHERE reporter_id = ANY(${allUserIds}::uuid[]) OR reported_user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

before(async () => {
  if (!dbReachable) return;
  await cleanup();
  for (const id of allUserIds) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-rep-" + id}, 'Test User')`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

beforeEach(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM user_reports WHERE reporter_id = ANY(${allUserIds}::uuid[]) OR reported_user_id = ANY(${allUserIds}::uuid[])`;
});

test("creates a valid report", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const report = await createReport(reporter, { reportedUserId: reported, reason: "spam" });
  assert.equal(report.status, "open");
  assert.equal(report.reportedUserId, reported);
  assert.equal(report.reason, "spam");
});

test("self-report is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () => createReport(reporter, { reportedUserId: reporter, reason: "spam" }),
    /SELF_REPORT/,
  );
});

test("invalid reason is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () => createReport(reporter, { reportedUserId: reported, reason: "not_a_real_reason" }),
    /INVALID_REASON/,
  );
});

test("nonexistent reported user is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () =>
      createReport(reporter, {
        reportedUserId: "eeee9999-0000-0000-0000-000000000099",
        reason: "spam",
      }),
    /USER_NOT_FOUND/,
  );
});

test("invalid contextType is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () =>
      createReport(reporter, { reportedUserId: reported, reason: "spam", contextType: "not_real" }),
    /INVALID_CONTEXT_TYPE/,
  );
});

test("details over 1000 characters is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const tooLong = "x".repeat(1001);
  await assert.rejects(
    () => createReport(reporter, { reportedUserId: reported, reason: "spam", details: tooLong }),
    /INVALID_DETAILS/,
  );
});

test("a second open report from the same reporter, same user, same context is rejected — duplicate-open protection", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createReport(reporter, {
    reportedUserId: reported,
    reason: "spam",
    contextType: "profile",
  });
  await assert.rejects(
    () =>
      createReport(reporter, {
        reportedUserId: reported,
        reason: "harassment",
        contextType: "profile",
      }),
    /REPORT_ALREADY_OPEN/,
  );
});

test("a different context from the same reporter/reported pair is allowed (not a blanket one-report-ever limit)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const first = await createReport(reporter, {
    reportedUserId: reported,
    reason: "spam",
    contextType: "profile",
  });
  const second = await createReport(reporter, {
    reportedUserId: reported,
    reason: "spam",
    contextType: "chat",
  });
  assert.notEqual(first.id, second.id);
});

test("report does not create or modify any user_blocks row — reporting never automatically blocks", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createReport(reporter, { reportedUserId: reported, reason: "harassment" });
  const blockRows =
    await sql`SELECT 1 FROM user_blocks WHERE blocker_id = ${reporter} AND blocked_id = ${reported}`;
  assert.equal(blockRows.length, 0);
});

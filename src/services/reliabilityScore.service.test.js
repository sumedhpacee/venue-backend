import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch, createJoinRequest, respondToJoinRequest, recordMatchAttendance;
let getReliabilityScore;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ createMatch, createJoinRequest, respondToJoinRequest, recordMatchAttendance } =
    await import("./matches.service.js"));
  ({ getReliabilityScore } = await import("./profile.services.js"));
}

let sportName;
const testUserIds = [];

before(async () => {
  if (!dbReachable) return;
  const sportRows = await sql`SELECT name FROM sports WHERE name = 'Volleyball' LIMIT 1`;
  sportName = sportRows[0].name;
});

after(async () => {
  if (!dbReachable) return;
  if (testUserIds.length === 0) return;
  await sql`DELETE FROM match_attendance WHERE marked_by = ANY(${testUserIds}::uuid[]) OR user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

/** Creates a fresh test user (random-ish UUID from a counter) and tracks it for cleanup. */
let userCounter = 0;
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `eeee${hex}-eeee-${hex}-eeee-${hex}eeee${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-reliability-" + id}, 'Test User')`;
  return id;
};

/** Creates a new match (creatorId as creator) and immediately has the creator mark their own attendance for it. */
const createAndMarkSelf = async (creatorId, status) => {
  const match = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-06-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  await recordMatchAttendance(match.id, creatorId, [{ userId: creatorId, status }]);
  return match.id;
};

test(
  "a user with no attendance records has a reliability score of 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const score = await getReliabilityScore(userId);
    assert.equal(score, 0);
  },
);

test(
  "a single 'attended' record scores 100",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "attended");
    const score = await getReliabilityScore(userId);
    assert.equal(score, 100);
  },
);

test(
  "a single 'late_cancel' record scores 50",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "late_cancel");
    const score = await getReliabilityScore(userId);
    assert.equal(score, 50);
  },
);

test(
  "a single 'no_show' record scores 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "no_show");
    const score = await getReliabilityScore(userId);
    assert.equal(score, 0);
  },
);

test(
  "mixed records calculate the correct average (4 attended + 1 late_cancel = 90, per the product examples)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "late_cancel");
    const score = await getReliabilityScore(userId);
    assert.equal(score, 90);
  },
);

test(
  "mixed records calculate the correct average (3 attended + 1 late_cancel + 1 no_show = 70, per the product examples)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "late_cancel");
    await createAndMarkSelf(userId, "no_show");
    const score = await getReliabilityScore(userId);
    assert.equal(score, 70);
  },
);

test(
  "updating (re-marking) an existing attendance record recalculates the score",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const matchId = await createAndMarkSelf(userId, "attended");
    assert.equal(await getReliabilityScore(userId), 100);

    // Re-mark the SAME match — upsert on (match_id, user_id), not a new row.
    await recordMatchAttendance(matchId, userId, [{ userId, status: "no_show" }]);
    assert.equal(await getReliabilityScore(userId), 0);

    await recordMatchAttendance(matchId, userId, [{ userId, status: "late_cancel" }]);
    assert.equal(await getReliabilityScore(userId), 50);
  },
);

test(
  "an unmarked participant (accepted joiner, never recorded) is excluded from the score",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const creatorId = await makeUser();
    const joinerId = await makeUser();

    // joinerId has one real attended record...
    const markedMatch = await createMatch({
      creatorId,
      sportName,
      matchType: "casual",
      matchDate: "2024-06-02",
      startTime: "10:00",
      endTime: "11:00",
      maxPlayers: 10,
      visibility: "public",
    });
    const { joinRequest } = await createJoinRequest(markedMatch.id, joinerId);
    await respondToJoinRequest(joinRequest.id, creatorId, "accept");
    await recordMatchAttendance(markedMatch.id, creatorId, [
      { userId: joinerId, status: "attended" },
    ]);

    // ...and is ALSO an accepted participant of a second match the creator
    // never records attendance for. That second, unmarked match must not
    // pull the average toward anything — no match_attendance row exists
    // for it at all.
    const unmarkedMatch = await createMatch({
      creatorId,
      sportName,
      matchType: "casual",
      matchDate: "2024-06-03",
      startTime: "10:00",
      endTime: "11:00",
      maxPlayers: 10,
      visibility: "public",
    });
    const { joinRequest: jr2 } = await createJoinRequest(unmarkedMatch.id, joinerId);
    await respondToJoinRequest(jr2.id, creatorId, "accept");
    // (intentionally never call recordMatchAttendance for unmarkedMatch)

    const score = await getReliabilityScore(joinerId);
    assert.equal(score, 100, "the unmarked match must not affect the average");
  },
);

test(
  "an unrelated user's attendance does not affect another user's score",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userA = await makeUser();
    const userB = await makeUser();

    await createAndMarkSelf(userA, "no_show"); // userA should end up at 0
    await createAndMarkSelf(userB, "attended"); // userB should end up at 100

    assert.equal(await getReliabilityScore(userA), 0);
    assert.equal(await getReliabilityScore(userB), 100);
  },
);

test(
  "a non-exact average is stored/returned correctly as a rounded decimal (2 attended + 1 no_show = 66.67)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "attended");
    await createAndMarkSelf(userId, "no_show");

    const score = await getReliabilityScore(userId);
    // (100 + 100 + 0) / 3 = 66.666... rounded to NUMERIC(5,2) => 66.67
    assert.equal(score, 66.67);

    const rows = await sql`SELECT reliability_score FROM profiles WHERE user_id = ${userId}`;
    assert.equal(Number(rows[0].reliability_score), 66.67);
  },
);

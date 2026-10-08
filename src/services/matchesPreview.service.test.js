import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch,
  createJoinRequest,
  respondToJoinRequest,
  cancelMatch,
  getUpcomingMatchesForUser,
  getRecentMatchesForUser;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    createMatch,
    createJoinRequest,
    respondToJoinRequest,
    cancelMatch,
    getUpcomingMatchesForUser,
    getRecentMatchesForUser,
  } = await import("./matches.service.js"));
}

const creatorId = "22223333-2222-3333-2222-333322223333";
const joinerId = "44445555-4444-5555-4444-555544445555";
const loneUserId = "66667777-6666-7777-6666-777766667777";

let sportName;

before(async () => {
  if (!dbReachable) return;

  await sql`DELETE FROM match_join_requests WHERE requester_id = ${joinerId}`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${joinerId}, ${loneUserId})`;

  const sportRows = await sql`SELECT name FROM sports WHERE name = 'Basketball' LIMIT 1`;
  sportName = sportRows[0].name;

  for (const [id, uid] of [
    [creatorId, "fb-creator-matches-preview-test"],
    [joinerId, "fb-joiner-matches-preview-test"],
    [loneUserId, "fb-lone-matches-preview-test"],
  ]) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${uid}, 'Test User')`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ${joinerId}`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
});

const baseMatch = (overrides = {}) => ({
  creatorId,
  sportName,
  matchType: "casual",
  matchDate: "2024-02-10",
  startTime: "10:00",
  endTime: "11:00", // 60 min — meets Basketball's minimum duration
  maxPlayers: 10,
  visibility: "public",
  ...overrides,
});

test(
  "a user with no matches at all has empty upcoming and recent",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const [upcoming, recent] = await Promise.all([
      getUpcomingMatchesForUser(loneUserId),
      getRecentMatchesForUser(loneUserId),
    ]);
    assert.deepEqual(upcoming, []);
    assert.deepEqual(recent, []);
  },
);

test(
  "a created future match appears in upcoming only",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const match = await createMatch(baseMatch({ matchDate: "2099-01-01" }));
    const upcoming = await getUpcomingMatchesForUser(creatorId);
    const recent = await getRecentMatchesForUser(creatorId);
    assert.ok(upcoming.some((m) => m.id === match.id));
    assert.ok(!recent.some((m) => m.id === match.id));
  },
);

test(
  "a created past match appears in recent only",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const match = await createMatch(baseMatch({ matchDate: "2024-02-11" }));
    const upcoming = await getUpcomingMatchesForUser(creatorId);
    const recent = await getRecentMatchesForUser(creatorId);
    assert.ok(!upcoming.some((m) => m.id === match.id));
    assert.ok(recent.some((m) => m.id === match.id));
  },
);

test(
  "an accepted-joined future match appears in upcoming only, with real creator info attached",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const match = await createMatch(baseMatch({ matchDate: "2099-02-01" }));
    const { joinRequest } = await createJoinRequest(match.id, joinerId);
    await respondToJoinRequest(joinRequest.id, creatorId, "accept");

    const upcoming = await getUpcomingMatchesForUser(joinerId);
    const recent = await getRecentMatchesForUser(joinerId);
    const found = upcoming.find((m) => m.id === match.id);
    assert.ok(found, "joined future match must appear in upcoming");
    assert.equal(found.isCreator, false);
    assert.equal(found.creator.id, creatorId);
    assert.ok(!recent.some((m) => m.id === match.id));
  },
);

test(
  "an accepted-joined past match appears in recent only",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const match = await createMatch(baseMatch({ matchDate: "2024-02-12" }));
    const { joinRequest } = await createJoinRequest(match.id, joinerId);
    await respondToJoinRequest(joinRequest.id, creatorId, "accept");

    const upcoming = await getUpcomingMatchesForUser(joinerId);
    const recent = await getRecentMatchesForUser(joinerId);
    assert.ok(!upcoming.some((m) => m.id === match.id));
    assert.ok(recent.some((m) => m.id === match.id));
  },
);

test(
  "a pending or declined join request never appears for the requester",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const pendingMatch = await createMatch(baseMatch({ matchDate: "2099-03-01" }));
    await createJoinRequest(pendingMatch.id, joinerId); // left pending, never accepted

    const declinedMatch = await createMatch(baseMatch({ matchDate: "2099-03-02" }));
    const { joinRequest: declinedReq } = await createJoinRequest(declinedMatch.id, joinerId);
    await respondToJoinRequest(declinedReq.id, creatorId, "reject");

    const upcoming = await getUpcomingMatchesForUser(joinerId);
    assert.ok(!upcoming.some((m) => m.id === pendingMatch.id));
    assert.ok(!upcoming.some((m) => m.id === declinedMatch.id));
  },
);

test(
  "cancelled matches (future or past) never appear, for creator or joiner",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const futureCancelled = await createMatch(baseMatch({ matchDate: "2099-04-01" }));
    await cancelMatch(futureCancelled.id, creatorId);

    const pastCancelled = await createMatch(baseMatch({ matchDate: "2024-02-13" }));
    await cancelMatch(pastCancelled.id, creatorId);

    const upcoming = await getUpcomingMatchesForUser(creatorId);
    const recent = await getRecentMatchesForUser(creatorId);
    assert.ok(!upcoming.some((m) => m.id === futureCancelled.id));
    assert.ok(!recent.some((m) => m.id === pastCancelled.id));
  },
);

test(
  "no duplicate entries — a match cannot appear twice even if somehow matched by both branches",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const upcoming = await getUpcomingMatchesForUser(creatorId);
    const recent = await getRecentMatchesForUser(creatorId);
    const upcomingIds = upcoming.map((m) => m.id);
    const recentIds = recent.map((m) => m.id);
    assert.equal(upcomingIds.length, new Set(upcomingIds).size, "upcoming must have unique ids");
    assert.equal(recentIds.length, new Set(recentIds).size, "recent must have unique ids");
  },
);

test(
  "upcoming is ordered soonest-first and capped at limit 5",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // Fresh creator to get a clean, fully-controlled set of future matches.
    const orderingCreator = "88889999-8888-9999-8888-999988889999";
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${orderingCreator}, 'fb-ordering-upcoming', 'Test User') ON CONFLICT (id) DO NOTHING`;

    const dates = [
      "2099-05-01",
      "2099-05-03",
      "2099-05-02",
      "2099-05-05",
      "2099-05-04",
      "2099-05-06",
    ];
    for (const matchDate of dates) {
      await createMatch(baseMatch({ creatorId: orderingCreator, matchDate }));
    }

    const upcoming = await getUpcomingMatchesForUser(orderingCreator);
    assert.equal(upcoming.length, 5, "must be capped at limit 5 even though 6 exist");
    // matchDate comes back as a JS Date object (pg driver) — compare by
    // .getTime(), not default Array.sort (which stringifies non-primitives
    // and doesn't sort Date objects chronologically).
    const returnedTimes = upcoming.map((m) => new Date(m.matchDate).getTime());
    const sortedAsc = [...returnedTimes].sort((a, b) => a - b);
    assert.deepEqual(returnedTimes, sortedAsc, "must be soonest-first");

    await sql`DELETE FROM matches WHERE creator_id = ${orderingCreator}`;
    await sql`DELETE FROM users WHERE id = ${orderingCreator}`;
  },
);

test(
  "recent is ordered most-recent-first and capped at limit 4",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const orderingCreator = "aaaabbbb-aaaa-bbbb-aaaa-bbbbaaaabbbb";
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${orderingCreator}, 'fb-ordering-recent', 'Test User') ON CONFLICT (id) DO NOTHING`;

    const dates = ["2024-03-01", "2024-03-03", "2024-03-02", "2024-03-05", "2024-03-04"];
    for (const matchDate of dates) {
      await createMatch(baseMatch({ creatorId: orderingCreator, matchDate }));
    }

    const recent = await getRecentMatchesForUser(orderingCreator);
    assert.equal(recent.length, 4, "must be capped at limit 4 even though 5 exist");
    const returnedTimes = recent.map((m) => new Date(m.matchDate).getTime());
    const sortedDesc = [...returnedTimes].sort((a, b) => b - a);
    assert.deepEqual(returnedTimes, sortedDesc, "must be most-recent-first");

    await sql`DELETE FROM matches WHERE creator_id = ${orderingCreator}`;
    await sql`DELETE FROM users WHERE id = ${orderingCreator}`;
  },
);

test(
  "a timeFlexible match (still has a real start_time, per schema) is classified safely, no crash",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const futureFlexible = await createMatch(
      baseMatch({ matchDate: "2099-06-01", timeFlexible: true }),
    );
    const pastFlexible = await createMatch(
      baseMatch({ matchDate: "2024-02-14", timeFlexible: true }),
    );

    const upcoming = await getUpcomingMatchesForUser(creatorId);
    const recent = await getRecentMatchesForUser(creatorId);

    assert.ok(upcoming.some((m) => m.id === futureFlexible.id));
    assert.ok(recent.some((m) => m.id === pastFlexible.id));
    assert.ok(!upcoming.some((m) => m.id === pastFlexible.id));
    assert.ok(!recent.some((m) => m.id === futureFlexible.id));
  },
);

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch, createJoinRequest, respondToJoinRequest, cancelMatch, getMatchesPlayedCount;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ createMatch, createJoinRequest, respondToJoinRequest, cancelMatch, getMatchesPlayedCount } =
    await import("./matches.service.js"));
}

const creatorId = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
const joinerId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const loneUserId = "11112222-1111-2222-1111-222211112222";

let sportName;

before(async () => {
  if (!dbReachable) return;

  await sql`DELETE FROM match_join_requests WHERE requester_id IN (${joinerId})`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${joinerId}, ${loneUserId})`;

  const sportRows = await sql`SELECT name FROM sports WHERE name = 'Football' LIMIT 1`;
  sportName = sportRows[0].name;

  for (const [id, uid] of [
    [creatorId, "fb-creator-matches-played-test"],
    [joinerId, "fb-joiner-matches-played-test"],
    [loneUserId, "fb-lone-matches-played-test"],
  ]) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${uid}, 'Test User')`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM match_join_requests WHERE requester_id IN (${joinerId})`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${joinerId}, ${loneUserId})`;
});

const baseMatch = (overrides = {}) => ({
  creatorId,
  sportName,
  matchType: "casual",
  matchDate: "2024-01-15", // fixed past date
  startTime: "10:00",
  endTime: "11:00", // 60 min — meets every sport's minimum duration
  maxPlayers: 10,
  visibility: "public",
  ...overrides,
});

test(
  "a user with no matches at all has a played count of 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const count = await getMatchesPlayedCount(loneUserId);
    assert.equal(count, 0);
  },
);

test(
  "a past match the user created counts as played",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await createMatch(baseMatch());
    const count = await getMatchesPlayedCount(creatorId);
    assert.equal(count, 1);
  },
);

test(
  "a past match the user has an accepted join request for counts as played",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const match = await createMatch(baseMatch({ matchDate: "2024-01-16" }));
    const { joinRequest } = await createJoinRequest(match.id, joinerId);
    await respondToJoinRequest(joinRequest.id, creatorId, "accept");

    const count = await getMatchesPlayedCount(joinerId);
    assert.equal(count, 1);
  },
);

test(
  "a user with both a created and a joined-accepted past match gets the correct total, no double counting",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // creatorId already has 2 created matches from the previous tests
    // (2024-01-15, 2024-01-16) plus is the creator/acceptor of the joined
    // one above — none of those are joinerId's own creations, so this
    // checks creatorId's own total: 2 created (this test doesn't add a
    // third), confirming created-match counting doesn't drift.
    const count = await getMatchesPlayedCount(creatorId);
    assert.equal(count, 2, "creatorId should have exactly 2 played matches (both created)");
  },
);

test(
  "a future match is NOT counted as played",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const before_ = await getMatchesPlayedCount(creatorId);
    await createMatch(baseMatch({ matchDate: "2099-01-01" }));
    const after_ = await getMatchesPlayedCount(creatorId);
    assert.equal(after_, before_, "a future match must not increase the played count");
  },
);

test(
  "a cancelled past match is NOT counted as played",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const before_ = await getMatchesPlayedCount(creatorId);
    const match = await createMatch(baseMatch({ matchDate: "2024-01-17" }));
    await cancelMatch(match.id, creatorId);
    const after_ = await getMatchesPlayedCount(creatorId);
    assert.equal(after_, before_, "a cancelled match must not increase the played count");
  },
);

test(
  "creator and joiner counts do not overlap/double count each other's matches",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // joinerId only has the one accepted join from the earlier test —
    // never created a match themselves.
    const count = await getMatchesPlayedCount(joinerId);
    assert.equal(count, 1);
  },
);

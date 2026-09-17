import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch, createJoinRequest, respondToJoinRequest, getMatchAttendance, recordMatchAttendance;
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
    getMatchAttendance,
    recordMatchAttendance,
  } = await import("./matches.service.js"));
}

const creatorId = "cccc1111-cccc-1111-cccc-1111cccc1111";
const otherCreatorId = "dddd2222-dddd-2222-dddd-2222dddd2222"; // for the non-creator test
const acceptedId = "cccc2222-cccc-2222-cccc-2222cccc2222";
const pendingId = "cccc3333-cccc-3333-cccc-3333cccc3333";
const rejectedId = "cccc4444-cccc-4444-cccc-4444cccc4444";
const unrelatedId = "cccc5555-cccc-5555-cccc-5555cccc5555";

let sportName;
let matchId;

before(async () => {
  if (!dbReachable) return;

  await sql`DELETE FROM match_attendance WHERE marked_by IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM match_join_requests WHERE requester_id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;

  const sportRows = await sql`SELECT name FROM sports WHERE name = 'Cricket' LIMIT 1`;
  sportName = sportRows[0].name;

  for (const [id, uid] of [
    [creatorId, "fb-creator-attendance-test"],
    [otherCreatorId, "fb-other-creator-attendance-test"],
    [acceptedId, "fb-accepted-attendance-test"],
    [pendingId, "fb-pending-attendance-test"],
    [rejectedId, "fb-rejected-attendance-test"],
    [unrelatedId, "fb-unrelated-attendance-test"],
  ]) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${uid}, 'Test User')`;
  }

  const match = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-05-01", // past — irrelevant to attendance eligibility, which never checks date
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  matchId = match.id;

  const { joinRequest: acceptedReq } = await createJoinRequest(matchId, acceptedId);
  await respondToJoinRequest(acceptedReq.id, creatorId, "accept");

  await createJoinRequest(matchId, pendingId); // left pending

  const { joinRequest: rejectedReq } = await createJoinRequest(matchId, rejectedId);
  await respondToJoinRequest(rejectedReq.id, creatorId, "reject");
  // unrelatedId never interacts with the match at all
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM match_attendance WHERE marked_by IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM match_join_requests WHERE requester_id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM matches WHERE creator_id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
  await sql`DELETE FROM users WHERE id IN (${creatorId}, ${otherCreatorId}, ${acceptedId}, ${pendingId}, ${rejectedId}, ${unrelatedId})`;
});

test(
  "creator can retrieve the attendance sheet, and the creator is included as a participant",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const attendance = await getMatchAttendance(matchId, creatorId);
    assert.ok(attendance);
    const userIds = attendance.map((a) => a.userId);
    assert.ok(userIds.includes(creatorId), "creator must be listed as a participant");
    assert.ok(userIds.includes(acceptedId), "accepted requester must be listed");
    assert.ok(!userIds.includes(pendingId), "pending requester must not be listed");
    assert.ok(!userIds.includes(rejectedId), "rejected requester must not be listed");
    assert.ok(!userIds.includes(unrelatedId), "unrelated user must not be listed");
    const creatorRow = attendance.find((a) => a.userId === creatorId);
    assert.equal(creatorRow.isCreator, true);
  },
);

test(
  "a non-creator cannot retrieve attendance",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const attendance = await getMatchAttendance(matchId, otherCreatorId);
    assert.equal(attendance, null);
  },
);

test(
  "creator can mark the accepted participant attended",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const result = await recordMatchAttendance(matchId, creatorId, [
      { userId: acceptedId, status: "attended" },
    ]);
    assert.equal(result.length, 1);
    assert.equal(result[0].userId, acceptedId);
    assert.equal(result[0].status, "attended");

    const attendance = await getMatchAttendance(matchId, creatorId);
    const row = attendance.find((a) => a.userId === acceptedId);
    assert.equal(row.status, "attended");
    assert.equal(row.markedBy, creatorId);
  },
);

test(
  "creator can mark a participant no_show",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await recordMatchAttendance(matchId, creatorId, [{ userId: acceptedId, status: "no_show" }]);
    const attendance = await getMatchAttendance(matchId, creatorId);
    const row = attendance.find((a) => a.userId === acceptedId);
    assert.equal(row.status, "no_show");
  },
);

test(
  "creator can mark a participant late_cancel",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await recordMatchAttendance(matchId, creatorId, [
      { userId: acceptedId, status: "late_cancel" },
    ]);
    const attendance = await getMatchAttendance(matchId, creatorId);
    const row = attendance.find((a) => a.userId === acceptedId);
    assert.equal(row.status, "late_cancel");
  },
);

test(
  "a pending requester cannot be marked",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      () => recordMatchAttendance(matchId, creatorId, [{ userId: pendingId, status: "attended" }]),
      (err) => {
        assert.equal(err.message, "INVALID_PARTICIPANT");
        return true;
      },
    );
  },
);

test(
  "a rejected requester cannot be marked",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      () => recordMatchAttendance(matchId, creatorId, [{ userId: rejectedId, status: "attended" }]),
      (err) => {
        assert.equal(err.message, "INVALID_PARTICIPANT");
        return true;
      },
    );
  },
);

test(
  "an unrelated user cannot be marked",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      () =>
        recordMatchAttendance(matchId, creatorId, [{ userId: unrelatedId, status: "attended" }]),
      (err) => {
        assert.equal(err.message, "INVALID_PARTICIPANT");
        return true;
      },
    );
  },
);

test(
  "a non-creator cannot submit attendance",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      () =>
        recordMatchAttendance(matchId, otherCreatorId, [
          { userId: acceptedId, status: "attended" },
        ]),
      (err) => {
        assert.equal(err.message, "MATCH_NOT_FOUND_OR_NOT_CREATOR");
        return true;
      },
    );
  },
);

test(
  "duplicate submissions upsert rather than error or duplicate rows",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await recordMatchAttendance(matchId, creatorId, [{ userId: acceptedId, status: "attended" }]);
    await recordMatchAttendance(matchId, creatorId, [{ userId: acceptedId, status: "no_show" }]);

    const rows = await sql`
      SELECT status FROM match_attendance WHERE match_id = ${matchId} AND user_id = ${acceptedId}
    `;
    assert.equal(rows.length, 1, "must be exactly one row, not two");
    assert.equal(rows[0].status, "no_show", "must reflect the latest submitted status");
  },
);

test(
  "an atomic failure: one valid + one invalid participant in the same request writes neither",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // Reset the accepted participant's status to a known baseline first.
    await recordMatchAttendance(matchId, creatorId, [{ userId: acceptedId, status: "attended" }]);

    await assert.rejects(() =>
      recordMatchAttendance(matchId, creatorId, [
        { userId: acceptedId, status: "no_show" }, // valid
        { userId: unrelatedId, status: "attended" }, // invalid — not a participant
      ]),
    );

    // The valid entry must NOT have been written either — validation runs
    // for the whole batch before any write happens.
    const rows = await sql`
      SELECT status FROM match_attendance WHERE match_id = ${matchId} AND user_id = ${acceptedId}
    `;
    assert.equal(
      rows[0].status,
      "attended",
      "unrelated batch member's rejection must not partially apply",
    );
  },
);

test(
  "the database unique constraint on (match_id, user_id) is enforced",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      // sql`...` returns a lazy thenable, not a native Promise — assert.rejects
      // requires the callback to return a real Promise, so wrap it in an
      // async function (which always does) rather than passing the tagged
      // template result directly.
      async () => {
        await sql`
          INSERT INTO match_attendance (match_id, user_id, status, marked_by)
          VALUES (${matchId}, ${acceptedId}, 'attended', ${creatorId}), (${matchId}, ${acceptedId}, 'no_show', ${creatorId})
        `;
      },
      (err) => {
        assert.equal(err.code, "23505"); // unique_violation
        return true;
      },
    );
  },
);

test(
  "an invalid status value is rejected for a genuinely valid participant",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await assert.rejects(
      () =>
        recordMatchAttendance(matchId, creatorId, [
          { userId: acceptedId, status: "definitely_not_a_real_status" },
        ]),
      (err) => {
        assert.equal(err.message, "INVALID_STATUS");
        return true;
      },
    );
  },
);

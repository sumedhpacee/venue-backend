import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch, createJoinRequest, respondToJoinRequest, recordMatchAttendance;
let getMatchMvp, setMatchMvp, getMvpCount;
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
  ({ getMatchMvp, setMatchMvp, getMvpCount } = await import("./matches.service.js"));
}

const creatorId = "ffff1111-ffff-1111-ffff-1111ffff1111";
const otherCreatorId = "ffff2222-ffff-2222-ffff-2222ffff2222"; // non-creator test
const attendedId = "ffff3333-ffff-3333-ffff-3333ffff3333";
const noShowId = "ffff4444-ffff-4444-ffff-4444ffff4444";
const lateCancelId = "ffff5555-ffff-5555-ffff-5555ffff5555";
const neverMarkedId = "ffff6666-ffff-6666-ffff-6666ffff6666"; // accepted, no attendance row at all
const unrelatedId = "ffff7777-ffff-7777-ffff-7777ffff7777"; // never joined the match

const allUserIds = [
  creatorId,
  otherCreatorId,
  attendedId,
  noShowId,
  lateCancelId,
  neverMarkedId,
  unrelatedId,
];

let sportName;
let pastMatchId; // has attendedId/noShowId/lateCancelId/neverMarkedId accepted, past, not cancelled
let futureMatchId; // has attendedId accepted, but in the future
let cancelledMatchId; // has attendedId accepted, past, but cancelled

const cleanup = async () => {
  await sql`DELETE FROM match_mvp_awards WHERE awarded_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_attendance WHERE marked_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

before(async () => {
  if (!dbReachable) return;
  await cleanup();

  const sportRows = await sql`SELECT name FROM sports WHERE name = 'Football' LIMIT 1`;
  sportName = sportRows[0].name;

  for (const id of allUserIds) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-mvp-" + id}, 'Test User')`;
  }

  const acceptAll = async (matchId) => {
    for (const requesterId of [attendedId, noShowId, lateCancelId, neverMarkedId]) {
      const { joinRequest } = await createJoinRequest(matchId, requesterId);
      await respondToJoinRequest(joinRequest.id, creatorId, "accept");
    }
  };

  // Past match — eligible for MVP.
  const past = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  pastMatchId = past.id;
  await acceptAll(pastMatchId);
  await recordMatchAttendance(pastMatchId, creatorId, [
    { userId: attendedId, status: "attended" },
    { userId: noShowId, status: "no_show" },
    { userId: lateCancelId, status: "late_cancel" },
    // neverMarkedId intentionally left with no attendance row at all.
  ]);

  // Future match — same participant, but the match hasn't happened yet.
  const future = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2099-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  futureMatchId = future.id;
  const { joinRequest: futureReq } = await createJoinRequest(futureMatchId, attendedId);
  await respondToJoinRequest(futureReq.id, creatorId, "accept");

  // Cancelled match — past date, but cancelled.
  const cancelled = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  cancelledMatchId = cancelled.id;
  const { joinRequest: cancelledReq } = await createJoinRequest(cancelledMatchId, attendedId);
  await respondToJoinRequest(cancelledReq.id, creatorId, "accept");
  await sql`UPDATE matches SET status = 'cancelled' WHERE id = ${cancelledMatchId}`;
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

const skip = !dbReachable && "test DB not reachable — run `npm run test:db:up` first";

test("creator can set MVP for an eligible attended participant", { skip }, async () => {
  const mvp = await setMatchMvp(pastMatchId, creatorId, attendedId);
  assert.equal(mvp.userId, attendedId);
  assert.equal(mvp.awardedBy, creatorId);
  assert.ok(mvp.createdAt);
});

test("a non-creator cannot set MVP", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, otherCreatorId, attendedId),
    (err) => {
      assert.equal(err.message, "MATCH_NOT_FOUND_OR_NOT_CREATOR");
      return true;
    },
  );
});

test("the selected MVP must be a genuine participant", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, creatorId, unrelatedId),
    (err) => {
      assert.equal(err.message, "MVP_NOT_PARTICIPANT");
      return true;
    },
  );
});

test("the creator cannot award themselves MVP", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, creatorId, creatorId),
    (err) => {
      assert.equal(err.message, "MVP_CANNOT_BE_CREATOR");
      return true;
    },
  );
});

test("a no-show participant cannot be MVP", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, creatorId, noShowId),
    (err) => {
      assert.equal(err.message, "MVP_NO_SHOW");
      return true;
    },
  );
});

test("a late-cancel participant cannot be MVP", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, creatorId, lateCancelId),
    (err) => {
      assert.equal(err.message, "MVP_LATE_CANCEL");
      return true;
    },
  );
});

test("a participant with no attendance record at all cannot be MVP", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(pastMatchId, creatorId, neverMarkedId),
    (err) => {
      assert.equal(err.message, "MVP_NO_ATTENDANCE_RECORD");
      return true;
    },
  );
});

test("MVP cannot be awarded for a cancelled match", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(cancelledMatchId, creatorId, attendedId),
    (err) => {
      assert.equal(err.message, "MATCH_CANCELLED");
      return true;
    },
  );
});

test("MVP cannot be awarded for a match that hasn't happened yet", { skip }, async () => {
  await assert.rejects(
    () => setMatchMvp(futureMatchId, creatorId, attendedId),
    (err) => {
      assert.equal(err.message, "MATCH_NOT_PAST");
      return true;
    },
  );
});

test(
  "only one MVP row exists per match — the DB UNIQUE(match_id) constraint",
  { skip },
  async () => {
    await setMatchMvp(pastMatchId, creatorId, attendedId);
    await assert.rejects(
      async () => {
        await sql`
        INSERT INTO match_mvp_awards (match_id, user_id, awarded_by)
        VALUES (${pastMatchId}, ${attendedId}, ${creatorId})
      `;
      },
      (err) => {
        assert.equal(err.code, "23505"); // unique_violation
        return true;
      },
    );
  },
);

test("the creator can change the MVP — no duplicate row is created", { skip }, async () => {
  await setMatchMvp(pastMatchId, creatorId, attendedId);

  // Mark a second eligible participant attended so they can become the new MVP.
  await recordMatchAttendance(pastMatchId, creatorId, [
    { userId: neverMarkedId, status: "attended" },
  ]);
  const changed = await setMatchMvp(pastMatchId, creatorId, neverMarkedId);
  assert.equal(changed.userId, neverMarkedId);

  const rows = await sql`SELECT user_id FROM match_mvp_awards WHERE match_id = ${pastMatchId}`;
  assert.equal(
    rows.length,
    1,
    "changing the MVP must update the row in place, not add a second one",
  );
  assert.equal(rows[0].user_id, neverMarkedId);

  // Restore neverMarkedId's attendance to "no record" state isn't possible
  // (can't un-mark), so re-set MVP back to attendedId for subsequent tests
  // that assume that baseline.
  await setMatchMvp(pastMatchId, creatorId, attendedId);
});

test("GET returns null when no MVP has been awarded for a match", { skip }, async () => {
  const mvp = await getMatchMvp(futureMatchId);
  assert.equal(mvp, null);
});

test("GET returns the saved MVP with display data", { skip }, async () => {
  await setMatchMvp(pastMatchId, creatorId, attendedId);
  const mvp = await getMatchMvp(pastMatchId);
  assert.ok(mvp);
  assert.equal(mvp.userId, attendedId);
  assert.equal(mvp.awardedBy, creatorId);
  assert.equal(mvp.displayName, "Test User");
  assert.ok(mvp.createdAt);
});

test("GET throws MATCH_NOT_FOUND for a nonexistent match", { skip }, async () => {
  await assert.rejects(
    () => getMatchMvp("00000000-0000-0000-0000-000000000000"),
    (err) => {
      assert.equal(err.message, "MATCH_NOT_FOUND");
      return true;
    },
  );
});

test("MVP count reflects the correct number of awards received", { skip }, async () => {
  await setMatchMvp(pastMatchId, creatorId, attendedId);

  // Award a second, distinct match to the same user to prove it's a real count.
  const secondPast = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-02-02",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  const { joinRequest } = await createJoinRequest(secondPast.id, attendedId);
  await respondToJoinRequest(joinRequest.id, creatorId, "accept");
  await recordMatchAttendance(secondPast.id, creatorId, [
    { userId: attendedId, status: "attended" },
  ]);
  await setMatchMvp(secondPast.id, creatorId, attendedId);

  const count = await getMvpCount(attendedId);
  assert.equal(count, 2, "one award per distinct match the user was awarded MVP in");
});

test("MVP count is genuinely zero for a user with no awards", { skip }, async () => {
  const count = await getMvpCount(unrelatedId);
  assert.equal(count, 0);
});

test("deleting a match cascades and removes its MVP award", { skip }, async () => {
  const throwaway = await createMatch({
    creatorId,
    sportName,
    matchType: "casual",
    matchDate: "2024-03-03",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 10,
    visibility: "public",
  });
  const { joinRequest } = await createJoinRequest(throwaway.id, attendedId);
  await respondToJoinRequest(joinRequest.id, creatorId, "accept");
  await recordMatchAttendance(throwaway.id, creatorId, [
    { userId: attendedId, status: "attended" },
  ]);
  await setMatchMvp(throwaway.id, creatorId, attendedId);

  const before = await sql`SELECT id FROM match_mvp_awards WHERE match_id = ${throwaway.id}`;
  assert.equal(before.length, 1);

  await sql`DELETE FROM matches WHERE id = ${throwaway.id}`;

  const afterDelete = await sql`SELECT id FROM match_mvp_awards WHERE match_id = ${throwaway.id}`;
  assert.equal(
    afterDelete.length,
    0,
    "ON DELETE CASCADE must remove the award when its match is deleted",
  );
});

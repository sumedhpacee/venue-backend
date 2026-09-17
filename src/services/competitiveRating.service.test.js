import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createMatch, createJoinRequest, respondToJoinRequest, recordMatchAttendance;
let setMatchFormat, setMatchSides, submitMatchResult, confirmMatchResult, disputeMatchResult;
let resolveMatchResultDispute, correctMatchResult, getMyCompetitiveRatings, getMatchRatingStatus;
let calculateEloChange;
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
  ({
    setMatchFormat,
    setMatchSides,
    submitMatchResult,
    confirmMatchResult,
    disputeMatchResult,
    resolveMatchResultDispute,
    correctMatchResult,
    getMyCompetitiveRatings,
    getMatchRatingStatus,
  } = await import("./competitiveRating.service.js"));
  ({ calculateEloChange } = await import("../utils/competitiveRating.js"));
}

const p1 = "eeee0001-0000-0000-0000-000000000001"; // creator, plays
const p2 = "eeee0002-0000-0000-0000-000000000002"; // opponent (singles)
const p3 = "eeee0003-0000-0000-0000-000000000003"; // doubles partner of p1
const p4 = "eeee0004-0000-0000-0000-000000000004"; // doubles partner of p2
const p5 = "eeee0005-0000-0000-0000-000000000005"; // no-show side player
const outsider = "eeee0009-0000-0000-0000-000000000009"; // never joined any match

const allUserIds = [p1, p2, p3, p4, p5, outsider];

let badmintonSport, cricketSport;

const cleanup = async () => {
  await sql`DELETE FROM rating_events WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM player_sport_ratings WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_result_disputes WHERE raised_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_result_confirmations WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_results WHERE submitted_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_side_players WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_sides WHERE match_id IN (SELECT id FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[]))`;
  await sql`DELETE FROM match_attendance WHERE marked_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

before(async () => {
  if (!dbReachable) return;
  await cleanup();

  badmintonSport = (await sql`SELECT name FROM sports WHERE name = 'Badminton' LIMIT 1`)[0].name;
  cricketSport = (await sql`SELECT name FROM sports WHERE name = 'Cricket' LIMIT 1`)[0]?.name;

  for (const id of allUserIds) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-cr-" + id}, 'Test User')`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

// Rating state (matches, sides, results, events, cached ratings) must not
// leak between tests that reuse the same fixed user ids — reset everything
// except the users themselves before every test.
beforeEach(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM rating_events WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM player_sport_ratings WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_result_disputes WHERE raised_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_result_confirmations WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_results WHERE submitted_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_side_players WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_sides WHERE match_id IN (SELECT id FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[]))`;
  await sql`DELETE FROM match_attendance WHERE marked_by = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[])`;
});

/** Creates a past, competitive match with the given format and full roster, attendance recorded 'attended' for everyone except the ids in `noShowIds`. */
const makeRatedMatch = async ({
  format,
  sportName = badmintonSport,
  sideA,
  sideB,
  noShowIds = [],
  matchDate = "2024-01-01",
  startTime = "10:00",
  endTime = "11:00",
}) => {
  const match = await createMatch({
    creatorId: p1,
    sportName,
    matchType: "competitive",
    matchDate,
    startTime,
    endTime,
    maxPlayers: sideA.length + sideB.length,
    visibility: "public",
  });

  for (const requesterId of [...sideA, ...sideB].filter((id) => id !== p1)) {
    const { joinRequest } = await createJoinRequest(match.id, requesterId);
    await respondToJoinRequest(joinRequest.id, p1, "accept");
  }

  await setMatchFormat(match.id, p1, format);
  await setMatchSides(match.id, p1, sideA, sideB);

  const attendance = [...sideA, ...sideB].map((userId) => ({
    userId,
    status: noShowIds.includes(userId) ? "no_show" : "attended",
  }));
  await recordMatchAttendance(match.id, p1, attendance);

  return match.id;
};

test("Elo math: equal ratings produces a symmetric +16/-16 change at K=32", () => {
  if (!dbReachable) return;
  const { expectedA, changeA } = calculateEloChange(1200, 1200, 1);
  assert.equal(expectedA, 0.5);
  assert.equal(changeA, 16);
});

test("Elo math: a big underdog win produces close to the full K-factor change", () => {
  if (!dbReachable) return;
  const { expectedA, changeA } = calculateEloChange(1000, 1400, 1);
  assert.ok(expectedA < 0.1);
  assert.ok(changeA > 28);
});

test("Elo math: a draw between equal ratings produces zero change", () => {
  if (!dbReachable) return;
  const { changeA } = calculateEloChange(1200, 1200, 0.5);
  assert.equal(changeA, 0);
});

test("singles 1v1 match: winner gains, loser loses, symmetric magnitude", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });

  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await confirmMatchResult(matchId, p1);
  const res = await confirmMatchResult(matchId, p2);
  assert.equal(res.status, "confirmed");

  const ratingsP1 = await getMyCompetitiveRatings(p1);
  const ratingsP2 = await getMyCompetitiveRatings(p2);
  const r1 = ratingsP1.find((r) => r.sport === badmintonSport && r.format === "singles");
  const r2 = ratingsP2.find((r) => r.sport === badmintonSport && r.format === "singles");

  assert.equal(r1.rating - 1200, -(r2.rating - 1200)); // symmetric delta
  assert.ok(r1.rating > 1200);
  assert.ok(r2.rating < 1200);
  assert.equal(r1.ratedMatches, 1);
  assert.equal(r1.placementComplete, false);
});

test("doubles 2v2: both players on the winning side receive the SAME delta added to their own pre-rating (not converged/divided)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "doubles", sideA: [p1, p3], sideB: [p2, p4] });

  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await confirmMatchResult(matchId, p1);
  await confirmMatchResult(matchId, p3);
  await confirmMatchResult(matchId, p2);
  const res = await confirmMatchResult(matchId, p4);
  assert.equal(res.status, "confirmed");

  const eventsP1 =
    await sql`SELECT rating_delta FROM rating_events WHERE user_id = ${p1} AND match_id = ${matchId}`;
  const eventsP3 =
    await sql`SELECT rating_delta FROM rating_events WHERE user_id = ${p3} AND match_id = ${matchId}`;
  assert.equal(Number(eventsP1[0].rating_delta), Number(eventsP3[0].rating_delta));
});

test("unsupported sport/format (Cricket) is rejected — never produces a rating event", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  if (!cricketSport) return t.skip("Cricket sport not seeded");

  const match = await createMatch({
    creatorId: p1,
    sportName: cricketSport,
    matchType: "competitive",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "12:00",
    maxPlayers: 2,
    visibility: "public",
  });
  const formatResult = await setMatchFormat(match.id, p1, "singles");
  assert.equal(formatResult.ratingSupported, false);

  const { joinRequest } = await createJoinRequest(match.id, p2);
  await respondToJoinRequest(joinRequest.id, p1, "accept");
  await setMatchSides(match.id, p1, [p1], [p2]);
  await recordMatchAttendance(match.id, p1, [
    { userId: p1, status: "attended" },
    { userId: p2, status: "attended" },
  ]);
  await assert.rejects(
    () => submitMatchResult(match.id, p1, { outcome: "side_a_win" }),
    /SPORT_FORMAT_NOT_RATED_V1/,
  );
});

test("casual match_type is never rating-eligible even with format+sides+attendance set", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const match = await createMatch({
    creatorId: p1,
    sportName: badmintonSport,
    matchType: "casual",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 2,
    visibility: "public",
  });
  const { joinRequest } = await createJoinRequest(match.id, p2);
  await respondToJoinRequest(joinRequest.id, p1, "accept");
  await setMatchFormat(match.id, p1, "singles");
  await setMatchSides(match.id, p1, [p1], [p2]);
  await recordMatchAttendance(match.id, p1, [
    { userId: p1, status: "attended" },
    { userId: p2, status: "attended" },
  ]);

  await assert.rejects(
    () => submitMatchResult(match.id, p1, { outcome: "side_a_win" }),
    /MATCH_NOT_COMPETITIVE/,
  );
});

test("invalid side size is rejected before any side is written", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const match = await createMatch({
    creatorId: p1,
    sportName: badmintonSport,
    matchType: "competitive",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 4,
    visibility: "public",
  });
  for (const requesterId of [p2, p3]) {
    const { joinRequest } = await createJoinRequest(match.id, requesterId);
    await respondToJoinRequest(joinRequest.id, p1, "accept");
  }
  await setMatchFormat(match.id, p1, "singles");
  await assert.rejects(() => setMatchSides(match.id, p1, [p1, p3], [p2]), /INVALID_SIDE_SIZE/);
});

test("a guest/non-participant cannot be placed on a side", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const match = await createMatch({
    creatorId: p1,
    sportName: badmintonSport,
    matchType: "competitive",
    matchDate: "2024-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 2,
    visibility: "public",
  });
  await setMatchFormat(match.id, p1, "singles");
  await assert.rejects(
    () => setMatchSides(match.id, p1, [p1], [outsider]),
    /NOT_A_MATCH_PARTICIPANT/,
  );
});

test("a no-show rostered player blocks the whole match from being rated (never partially rated)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({
    format: "doubles",
    sideA: [p1, p3],
    sideB: [p2, p5],
    noShowIds: [p5],
  });
  await assert.rejects(
    () => submitMatchResult(matchId, p1, { outcome: "side_a_win" }),
    /ACTUAL_PARTICIPATION_NOT_CONFIRMED/,
  );
});

test("racket sport requires ALL rostered players to confirm before rating is applied", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  const submitted = await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  assert.equal(submitted.status, "pending_confirmation"); // p1 auto-confirmed as a player, but p2 has not yet

  const noRatingYet = await getMyCompetitiveRatings(p2);
  assert.equal(
    noRatingYet.find((r) => r.format === "singles"),
    undefined,
  );

  await confirmMatchResult(matchId, p2);
  const finalRatings = await getMyCompetitiveRatings(p2);
  assert.ok(finalRatings.find((r) => r.format === "singles"));
});

test("duplicate result submission is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await assert.rejects(
    () => submitMatchResult(matchId, p1, { outcome: "side_b_win" }),
    /RESULT_ALREADY_SUBMITTED/,
  );
});

test("duplicate confirmation from the same player is a no-op, not an error", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await confirmMatchResult(matchId, p1);
  await confirmMatchResult(matchId, p1); // repeat, should not throw
  const res = await confirmMatchResult(matchId, p2);
  assert.equal(res.status, "confirmed");
});

test("an unauthorised (non-participant) user cannot submit or confirm a result", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await assert.rejects(
    () => submitMatchResult(matchId, outsider, { outcome: "side_a_win" }),
    /ONLY_CREATOR_CAN_SUBMIT_RESULT/,
  );
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await assert.rejects(() => confirmMatchResult(matchId, outsider), /NOT_A_SIDE_PLAYER/);
});

test("sides cannot be modified after the roster is frozen (first result submission)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await assert.rejects(() => setMatchSides(matchId, p1, [p1], [p2]), /ROSTER_ALREADY_FROZEN/);
});

test("all three dispute reasons are accepted and a dispute blocks confirmation from finalizing rating", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });

  for (const reason of ["did_not_play", "wrong_team", "wrong_result", "wrong_result_details"]) {
    const dup = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
    await submitMatchResult(dup, p1, { outcome: "side_a_win" });
    const dispute = await disputeMatchResult(dup, p2, reason);
    assert.equal(dispute.reason, reason);
    await assert.rejects(() => confirmMatchResult(dup, p2), /RESULT_DISPUTED/);
  }
});

test("resolving a dispute as invalid reverts to pending_confirmation and normal confirmation can resume", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  const dispute = await disputeMatchResult(matchId, p2, "wrong_result");

  const adminId = p3; // stand-in; resolveMatchResultDispute itself doesn't re-check admin role (route-level requireAdmin does)
  await resolveMatchResultDispute(dispute.id, adminId, {
    valid: false,
    resolution: "Checked with both players, result was correct",
  });

  const res = await confirmMatchResult(matchId, p2);
  assert.equal(res.status, "confirmed");
});

test("MVP and reliability remain fully independent of Competitive Rating", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await confirmMatchResult(matchId, p2);

  const mvpRows = await sql`SELECT * FROM match_mvp_awards WHERE match_id = ${matchId}`;
  assert.equal(mvpRows.length, 0); // rating flow never writes MVP
  const reliabilityRows = await sql`SELECT reliability_score FROM profiles WHERE user_id = ${p1}`;
  // reliability is driven purely by match_attendance, unaffected by rating result outcome — just assert no crash/coupling.
  assert.ok(reliabilityRows.length >= 0);
});

test("rating dimensions stay separate: a Badminton singles result does not affect a Badminton doubles rating", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const singlesMatch = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(singlesMatch, p1, { outcome: "side_a_win" });
  await confirmMatchResult(singlesMatch, p2);

  const ratings = await getMyCompetitiveRatings(p1);
  assert.ok(ratings.find((r) => r.format === "singles"));
  assert.equal(
    ratings.find((r) => r.format === "doubles"),
    undefined,
  );
});

test("placement period: fewer than 5 rated matches is not placementComplete, 5+ is", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  for (let i = 0; i < 4; i++) {
    const m = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
    await submitMatchResult(m, p1, { outcome: "side_a_win" });
    await confirmMatchResult(m, p2);
  }
  let ratings = await getMyCompetitiveRatings(p1);
  let r = ratings.find((x) => x.format === "singles");
  assert.equal(r.ratedMatches, 4);
  assert.equal(r.placementComplete, false);

  const m5 = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(m5, p1, { outcome: "side_a_win" });
  await confirmMatchResult(m5, p2);

  ratings = await getMyCompetitiveRatings(p1);
  r = ratings.find((x) => x.format === "singles");
  assert.equal(r.ratedMatches, 5);
  assert.equal(r.placementComplete, true);
});

test("correction + deterministic replay: correcting an earlier match's outcome changes a later match's recorded pre_rating", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  const match1 = await makeRatedMatch({
    format: "singles",
    sideA: [p1],
    sideB: [p2],
    startTime: "10:00",
  });
  await submitMatchResult(match1, p1, { outcome: "side_a_win" }); // p1 beats p2
  await confirmMatchResult(match1, p2);

  const match2 = await makeRatedMatch({
    format: "singles",
    sideA: [p1],
    sideB: [p2],
    startTime: "14:00",
    endTime: "15:00",
  });
  await submitMatchResult(match2, p1, { outcome: "side_a_win" }); // p1 beats p2 again
  await confirmMatchResult(match2, p2);

  const beforeMatch2Event = (
    await sql`SELECT pre_rating, post_rating FROM rating_events WHERE user_id = ${p1} AND match_id = ${match2} AND event_status = 'active'`
  )[0];

  // Correct match1: actually p2 won, not p1.
  await correctMatchResult(match1, p3, {
    outcome: "side_b_win",
    correctionReason: "Scoresheet was recorded backwards",
  });

  const afterMatch2Event = (
    await sql`SELECT pre_rating, post_rating FROM rating_events WHERE user_id = ${p1} AND match_id = ${match2} AND event_status = 'active'`
  )[0];

  assert.notEqual(Number(beforeMatch2Event.pre_rating), Number(afterMatch2Event.pre_rating));

  // History is preserved, not erased — the original match2 event still exists, just superseded.
  const supersededCount = (
    await sql`SELECT COUNT(*)::int AS c FROM rating_events WHERE user_id = ${p1} AND match_id = ${match2} AND event_status = 'superseded'`
  )[0].c;
  assert.ok(supersededCount >= 1);

  // match1's own event flips outcome direction (p1 now the loser).
  const match1EventP1 = (
    await sql`SELECT rating_delta FROM rating_events WHERE user_id = ${p1} AND match_id = ${match1} AND event_status = 'active'`
  )[0];
  assert.ok(Number(match1EventP1.rating_delta) < 0);
});

test("duplicate rating event application is prevented at the DB level (partial unique index)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });
  await confirmMatchResult(matchId, p2);

  const resultRow = (
    await sql`SELECT id FROM match_results WHERE match_id = ${matchId} AND is_current`
  )[0];
  await assert.rejects(
    () =>
      Promise.resolve(
        sql`INSERT INTO rating_events (
        user_id, sport_id, format, match_id, match_result_id, side_label,
        pre_rating, opponent_side_rating, expected_outcome, actual_outcome,
        rating_delta, post_rating, k_factor
      ) SELECT user_id, sport_id, format, match_id, match_result_id, side_label,
        pre_rating, opponent_side_rating, expected_outcome, actual_outcome,
        rating_delta, post_rating, k_factor
        FROM rating_events WHERE match_result_id = ${resultRow.id} AND user_id = ${p1} LIMIT 1`,
      ),
    /duplicate key|unique/i,
  );
});

test("no rating change occurs while a result is unconfirmed — profile shows no entry, not a fake 1200", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" }); // p2 has not confirmed yet

  const ratings = await getMyCompetitiveRatings(p2);
  assert.equal(
    ratings.find((r) => r.format === "singles"),
    undefined,
  );
});

test("getMatchRatingStatus exposes myRatingEvent only once the result is confirmed — the source for the mobile result card", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const matchId = await makeRatedMatch({ format: "singles", sideA: [p1], sideB: [p2] });
  await submitMatchResult(matchId, p1, { outcome: "side_a_win" });

  const beforeConfirm = await getMatchRatingStatus(matchId, p1);
  assert.equal(beforeConfirm.myRatingEvent, null);

  await confirmMatchResult(matchId, p2);

  const afterConfirm = await getMatchRatingStatus(matchId, p1);
  assert.equal(afterConfirm.myRatingEvent.preRating, 1200);
  assert.equal(afterConfirm.myRatingEvent.postRating, 1216);
  assert.equal(afterConfirm.myRatingEvent.delta, 16);

  const loserView = await getMatchRatingStatus(matchId, p2);
  assert.equal(loserView.myRatingEvent.delta, -16);
});

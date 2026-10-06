import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createPlayCall, listIncomingPlayCalls, listOutgoingPlayCalls, getPlayCallById;
let getPlayCallByConversationId, linkPlayCallToMatch;
let acceptPlayCall, declinePlayCall, withdrawPlayCall;
let createBlock, removeBlock, getBlockStatus;
let getPublicProfile;
let createMatch, cancelMatch;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    createPlayCall,
    listIncomingPlayCalls,
    listOutgoingPlayCalls,
    getPlayCallById,
    getPlayCallByConversationId,
    linkPlayCallToMatch,
    acceptPlayCall,
    declinePlayCall,
    withdrawPlayCall,
  } = await import("./playCalls.service.js"));
  ({ createBlock, removeBlock, getBlockStatus } = await import("./blocks.service.js"));
  ({ getPublicProfile } = await import("./profile.services.js"));
  ({ createMatch, cancelMatch } = await import("./matches.service.js"));
}

const p1 = "cccc0001-0000-0000-0000-000000000001"; // sender
const p2 = "cccc0002-0000-0000-0000-000000000002"; // recipient
const p3 = "cccc0003-0000-0000-0000-000000000003"; // third party / no sport
const outsider = "cccc0009-0000-0000-0000-000000000009"; // never involved

const allUserIds = [p1, p2, p3, outsider];

let badmintonSportId, badmintonSportName, tennisSportId;

const cleanup = async () => {
  await sql`DELETE FROM notifications WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM play_calls WHERE sender_id = ANY(${allUserIds}::uuid[]) OR recipient_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM user_blocks WHERE blocker_id = ANY(${allUserIds}::uuid[]) OR blocked_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM conversation_participants WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM conversations WHERE dm_user1_id = ANY(${allUserIds}::uuid[]) OR dm_user2_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM user_sports WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

before(async () => {
  if (!dbReachable) return;
  await cleanup();

  const badminton = (await sql`SELECT id, name FROM sports WHERE name = 'Badminton' LIMIT 1`)[0];
  badmintonSportId = badminton.id;
  badmintonSportName = badminton.name;
  tennisSportId = (await sql`SELECT id FROM sports WHERE name = 'Tennis' LIMIT 1`)[0].id;

  for (const id of allUserIds) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-pc-" + id}, 'Test User')`;
    await sql`INSERT INTO profiles (user_id, first_name) VALUES (${id}, 'Test')`;
  }
  // p3 and outsider deliberately have no user_sports rows for most tests.
  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${p1}, ${badmintonSportId}), (${p2}, ${badmintonSportId})`;
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

// Play Calls, notifications, blocks and DMs must not leak between tests
// that reuse the same fixed user ids.
beforeEach(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM notifications WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM play_calls WHERE sender_id = ANY(${allUserIds}::uuid[]) OR recipient_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM user_blocks WHERE blocker_id = ANY(${allUserIds}::uuid[]) OR blocked_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM conversation_participants WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM conversations WHERE dm_user1_id = ANY(${allUserIds}::uuid[]) OR dm_user2_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE creator_id = ANY(${allUserIds}::uuid[])`;
});

// ─── 1-8: create ────────────────────────────────────────────────────────

test("1. create a valid Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  assert.equal(pc.status, "pending");
  assert.equal(pc.direction, "outgoing");
  assert.equal(pc.sport.name, badmintonSportName);
  assert.equal(pc.recipient.id, p2);
});

test("2. sender not playing the sport is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () => createPlayCall(p3, p2, { sportId: badmintonSportId }),
    /SPORT_NOT_SELECTED/,
  );
});

test("3. self Play Call is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () => createPlayCall(p1, p1, { sportId: badmintonSportId }),
    /SELF_PLAY_CALL/,
  );
});

test("4. nonexistent recipient is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await assert.rejects(
    () => createPlayCall(p1, "cccc9999-0000-0000-0000-000000000099", { sportId: badmintonSportId }),
    /USER_NOT_FOUND/,
  );
});

test("5. blocked recipient (sender blocked them) rejects the call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createBlock(p1, p2);
  await assert.rejects(() => createPlayCall(p1, p2, { sportId: badmintonSportId }), /USER_BLOCKED/);
  await removeBlock(p1, p2);
});

test("6. recipient has blocked sender rejects the call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createBlock(p2, p1);
  await assert.rejects(() => createPlayCall(p1, p2, { sportId: badmintonSportId }), /USER_BLOCKED/);
  await removeBlock(p2, p1);
});

test("7. duplicate pending Play Call (same sender/recipient/sport) is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await assert.rejects(
    () => createPlayCall(p1, p2, { sportId: badmintonSportId }),
    /PLAY_CALL_ALREADY_PENDING/,
  );
});

test("8. reverse-direction call resolves into one mutual accepted connection, not two pending rows", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const first = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  assert.equal(first.status, "pending");

  const second = await createPlayCall(p2, p1, { sportId: badmintonSportId });
  assert.equal(second.status, "accepted");
  assert.ok(second.conversationId);

  const incoming = await listIncomingPlayCalls(p1);
  const outgoing = await listOutgoingPlayCalls(p1);
  const allInvolvingP1 = [...incoming, ...outgoing];
  const pendingCount = allInvolvingP1.filter((c) => c.status === "pending").length;
  assert.equal(pendingCount, 0);

  const acceptedRows = await sql`
    SELECT id FROM play_calls
    WHERE ((sender_id = ${p1} AND recipient_id = ${p2}) OR (sender_id = ${p2} AND recipient_id = ${p1}))
      AND status = 'accepted'
  `;
  assert.equal(acceptedRows.length, 1);
});

// ─── 9-11: reads ────────────────────────────────────────────────────────

test("9. incoming list shows the call for the recipient", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const incoming = await listIncomingPlayCalls(p2);
  assert.equal(incoming.length, 1);
  assert.equal(incoming[0].direction, "incoming");
  assert.equal(incoming[0].sender.id, p1);
});

test("10. outgoing list shows the call for the sender", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const outgoing = await listOutgoingPlayCalls(p1);
  assert.equal(outgoing.length, 1);
  assert.equal(outgoing[0].direction, "outgoing");
  assert.equal(outgoing[0].recipient.id, p2);
});

test("11. single-call authorization: only sender or recipient can fetch it", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const bySender = await getPlayCallById(pc.id, p1);
  const byRecipient = await getPlayCallById(pc.id, p2);
  assert.equal(bySender.id, pc.id);
  assert.equal(byRecipient.id, pc.id);
  await assert.rejects(() => getPlayCallById(pc.id, outsider), /PLAY_CALL_NOT_ACCESSIBLE/);
});

// ─── 12-15: accept ──────────────────────────────────────────────────────

test("12. recipient accepts a valid pending Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const accepted = await acceptPlayCall(pc.id, p2);
  assert.equal(accepted.status, "accepted");
  assert.ok(accepted.conversationId);
});

test("13. accept by the wrong user (not the recipient) is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await assert.rejects(() => acceptPlayCall(pc.id, p1), /NOT_PLAY_CALL_RECIPIENT/);
  await assert.rejects(() => acceptPlayCall(pc.id, outsider), /NOT_PLAY_CALL_RECIPIENT/);
});

test("14. accepting an expired Play Call is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await sql`UPDATE play_calls SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = ${pc.id}`;
  await assert.rejects(() => acceptPlayCall(pc.id, p2), /PLAY_CALL_EXPIRED/);
  const row = (await sql`SELECT status FROM play_calls WHERE id = ${pc.id}`)[0];
  assert.equal(row.status, "expired");
});

test("15. accepting after a block exists is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  // Block created independently of the pending call's own auto-resolution
  // (simulating a block that lands in the gap before accept runs).
  await sql`INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (${p2}, ${p1})`;
  await assert.rejects(() => acceptPlayCall(pc.id, p2), /USER_BLOCKED/);
  await sql`DELETE FROM user_blocks WHERE blocker_id = ${p2} AND blocked_id = ${p1}`;
});

// ─── 16-17: decline ─────────────────────────────────────────────────────

test("16. recipient declines a valid pending Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const declined = await declinePlayCall(pc.id, p2);
  assert.equal(declined.status, "declined");
});

test("17. decline by the wrong user is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await assert.rejects(() => declinePlayCall(pc.id, p1), /NOT_PLAY_CALL_RECIPIENT/);
});

// ─── 18-20: withdraw ────────────────────────────────────────────────────

test("18. sender withdraws a valid pending Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const withdrawn = await withdrawPlayCall(pc.id, p1);
  assert.equal(withdrawn.status, "withdrawn");
});

test("19. withdraw by the wrong user is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await assert.rejects(() => withdrawPlayCall(pc.id, p2), /NOT_PLAY_CALL_SENDER/);
});

test("20. withdraw after acceptance is rejected — history is not mutable after resolution", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  await assert.rejects(() => withdrawPlayCall(pc.id, p1), /PLAY_CALL_NOT_PENDING/);
});

// ─── 21: lazy expiration ────────────────────────────────────────────────

test("21. lazy expiration: a stale pending call reads as expired and gets persisted", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await sql`UPDATE play_calls SET expires_at = NOW() - INTERVAL '1 hour' WHERE id = ${pc.id}`;

  const incoming = await listIncomingPlayCalls(p2);
  assert.equal(incoming.find((c) => c.id === pc.id).status, "expired");

  const row = (await sql`SELECT status FROM play_calls WHERE id = ${pc.id}`)[0];
  assert.equal(row.status, "expired");
});

// ─── 22-23: notifications ───────────────────────────────────────────────

test("22. creating a Play Call creates a recipient notification", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const rows = await sql`
    SELECT * FROM notifications WHERE user_id = ${p2} AND reference_id = ${pc.id} AND type = 'play_call_received'
  `;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action_status, "pending");
  assert.equal(rows[0].actor_id, p1);
});

test("23. Socket.IO emission path runs without error when no server is attached (getIO() returns undefined in tests)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  // notifyUser() (src/utils/notify.js) unconditionally calls getIO() and
  // only emits `if (io)` — there is no test harness anywhere in this
  // codebase that spins up a real Socket.IO server to assert transport-
  // level emission (confirmed absent project-wide), so this test asserts
  // the same thing every other notification-creating test in this file
  // implicitly relies on: notifyUser's DB-write half completes normally,
  // proving the shared emit-or-skip code path didn't throw.
  await assert.doesNotReject(() => createPlayCall(p1, p2, { sportId: badmintonSportId }));
});

// ─── 24-27: DM / acceptance mechanics ──────────────────────────────────

test("24. an accepted Play Call creates exactly one DM conversation", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);

  const convos = await sql`
    SELECT id FROM conversations
    WHERE type = 'dm' AND ((dm_user1_id = ${p1} AND dm_user2_id = ${p2}) OR (dm_user1_id = ${p2} AND dm_user2_id = ${p1}))
  `;
  assert.equal(convos.length, 1);
});

test("25. duplicate accept (calling accept twice) is safe — second call is rejected, no double DM/notification", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  await assert.rejects(() => acceptPlayCall(pc.id, p2), /PLAY_CALL_NOT_PENDING/);

  const convos = await sql`
    SELECT id FROM conversations
    WHERE type = 'dm' AND ((dm_user1_id = ${p1} AND dm_user2_id = ${p2}) OR (dm_user1_id = ${p2} AND dm_user2_id = ${p1}))
  `;
  assert.equal(convos.length, 1);
});

test("26. concurrent accept calls: exactly one succeeds", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });

  const results = await Promise.allSettled([acceptPlayCall(pc.id, p2), acceptPlayCall(pc.id, p2)]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(rejected[0].reason.message, /PLAY_CALL_NOT_PENDING/);
});

test("27. concurrent accept vs withdraw: exactly one wins, no corrupted state", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });

  const results = await Promise.allSettled([
    acceptPlayCall(pc.id, p2),
    withdrawPlayCall(pc.id, p1),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  assert.equal(fulfilled.length, 1); // exactly one of the two operations won

  const row = (await sql`SELECT status FROM play_calls WHERE id = ${pc.id}`)[0];
  assert.ok(["accepted", "withdrawn"].includes(row.status));
});

// ─── 28-30: block integration ───────────────────────────────────────────

test("28. blocking resolves pending Play Calls in both directions correctly", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const outgoing = await createPlayCall(p1, p2, { sportId: badmintonSportId }); // p1 -> p2
  // p2 needs tennis in user_sports since p2 is the SENDER of the next call.
  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${p2}, ${tennisSportId}) ON CONFLICT DO NOTHING`;
  const incoming = await createPlayCall(p2, p1, { sportId: tennisSportId }); // p2 -> p1 (different sport, stays separate)

  await createBlock(p1, p2);

  const outgoingRow = (await sql`SELECT status FROM play_calls WHERE id = ${outgoing.id}`)[0];
  const incomingRow = (await sql`SELECT status FROM play_calls WHERE id = ${incoming.id}`)[0];
  assert.equal(outgoingRow.status, "withdrawn"); // p1's own outgoing call -> withdrawn
  assert.equal(incomingRow.status, "declined"); // p2's call to p1 -> declined

  await removeBlock(p1, p2);
  await sql`DELETE FROM user_sports WHERE user_id = ${p2} AND sport_id = ${tennisSportId}`;
});

test("29. blocking prevents future Play Calls", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createBlock(p1, p2);
  await assert.rejects(() => createPlayCall(p1, p2, { sportId: badmintonSportId }), /USER_BLOCKED/);
  await assert.rejects(() => createPlayCall(p2, p1, { sportId: badmintonSportId }), /USER_BLOCKED/);
  const status = await getBlockStatus(p1, p2);
  assert.equal(status.blockedByMe, true);
  await removeBlock(p1, p2);
});

test("30. historical withdrawn/declined records are preserved, never deleted", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc1 = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await withdrawPlayCall(pc1.id, p1);

  // p1 needs tennis in user_sports since p1 is the SENDER of this second call.
  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${p1}, ${tennisSportId}) ON CONFLICT DO NOTHING`;
  const pc2 = await createPlayCall(p1, p2, { sportId: tennisSportId });
  await declinePlayCall(pc2.id, p2);

  const rows = await sql`SELECT id, status FROM play_calls WHERE id IN (${pc1.id}, ${pc2.id})`;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => ["withdrawn", "declined"].includes(r.status)));

  await sql`DELETE FROM user_sports WHERE user_id = ${p1} AND sport_id = ${tennisSportId}`;
});

// ─── 31-32: validation ──────────────────────────────────────────────────

test("31. format validation reuses the exact P10 format vocabulary", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const valid = await createPlayCall(p1, p2, { sportId: badmintonSportId, format: "doubles" });
  assert.equal(valid.format, "doubles");
  await withdrawPlayCall(valid.id, p1);

  await assert.rejects(
    () => createPlayCall(p1, p2, { sportId: badmintonSportId, format: "not_a_real_format" }),
    /INVALID_FORMAT/,
  );
});

test("32. context note length validation", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const tooLong = "x".repeat(281);
  await assert.rejects(
    () => createPlayCall(p1, p2, { sportId: badmintonSportId, contextNote: tooLong }),
    /INVALID_CONTEXT_NOTE/,
  );

  const ok = await createPlayCall(p1, p2, {
    sportId: badmintonSportId,
    contextNote: "  Free this weekend?  ",
  });
  assert.equal(ok.contextNote, "Free this weekend?"); // trimmed
});

// ─── 33: rate limiter wiring ─────────────────────────────────────────────

test("33. rate limiter is wired on the Play Call write routes", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const routesSrc = await import("node:fs/promises").then((fs) =>
    fs.readFile(new URL("../routes/playCalls.routes.js", import.meta.url), "utf8"),
  );
  assert.match(routesSrc, /playCallWriteLimiter/);
  assert.match(
    routesSrc,
    /router\.post\("\/", requireAuth, playCallWriteLimiter, createPlayCall\)/,
  );
  assert.match(
    routesSrc,
    /router\.post\("\/:id\/accept", requireAuth, playCallWriteLimiter, acceptPlayCall\)/,
  );
  assert.match(
    routesSrc,
    /router\.post\("\/:id\/decline", requireAuth, playCallWriteLimiter, declinePlayCall\)/,
  );
  assert.match(
    routesSrc,
    /router\.delete\("\/:id", requireAuth, playCallWriteLimiter, withdrawPlayCall\)/,
  );
});

// ─── 34: public profile leakage ─────────────────────────────────────────

test("34. public profile (as surfaced on a Play Call) never leaks private fields", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const senderProfileOnCall = pc.sender ?? (await getPlayCallById(pc.id, p2)).sender;

  const keys = Object.keys(senderProfileOnCall);
  for (const forbidden of [
    "email",
    "phone",
    "phoneNumber",
    "latitude",
    "longitude",
    "firebaseUid",
    "travelRadiusKm",
  ]) {
    assert.ok(!keys.includes(forbidden), `leaked field: ${forbidden}`);
  }
  assert.equal(typeof senderProfileOnCall.verified, "boolean");

  // Direct getPublicProfile check too, independent of the Play Call formatting layer.
  const direct = await getPublicProfile(p1);
  assert.equal(direct.email, undefined);
  assert.equal(direct.phone, undefined);
  assert.equal(direct.latitude, undefined);
});

// ─── 35-38: getPlayCallByConversationId (Phase P11.6) ───────────────────

test("35. getPlayCallByConversationId returns null for a conversation that was never a Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const result = await getPlayCallByConversationId("cccc0000-0000-0000-0000-000000000000", p1);
  assert.equal(result, null);
});

test("36. getPlayCallByConversationId finds the Play Call once accepted (both participants can look it up)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const accepted = await acceptPlayCall(pc.id, p2);
  assert.ok(accepted.conversationId);

  const bySender = await getPlayCallByConversationId(accepted.conversationId, p1);
  const byRecipient = await getPlayCallByConversationId(accepted.conversationId, p2);
  assert.equal(bySender.id, pc.id);
  assert.equal(byRecipient.id, pc.id);
});

test("37. getPlayCallByConversationId returns null for an unrelated user, never leaking the association", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const accepted = await acceptPlayCall(pc.id, p2);

  const result = await getPlayCallByConversationId(accepted.conversationId, outsider);
  assert.equal(result, null);
});

test("38. getPlayCallByConversationId returns the MOST RECENT Play Call when the same DM was reused for a second one", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const first = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const acceptedFirst = await acceptPlayCall(first.id, p2);
  assert.ok(acceptedFirst.conversationId);

  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${p1}, ${tennisSportId}) ON CONFLICT DO NOTHING`;
  const second = await createPlayCall(p1, p2, { sportId: tennisSportId });
  const acceptedSecond = await acceptPlayCall(second.id, p2);

  // Same pair -> same canonical DM reused (getOrCreateDmConversation).
  assert.equal(acceptedSecond.conversationId, acceptedFirst.conversationId);

  const result = await getPlayCallByConversationId(acceptedFirst.conversationId, p1);
  assert.equal(result.id, second.id); // the more recently created/accepted one

  await sql`DELETE FROM user_sports WHERE user_id = ${p1} AND sport_id = ${tennisSportId}`;
});

// ─── 39-45: linkPlayCallToMatch (Phase P11.7) ────────────────────────────

const makeMatch = (creatorId, overrides = {}) =>
  createMatch({
    creatorId,
    sportName: badmintonSportName,
    matchType: "casual",
    matchDate: "2026-01-01",
    startTime: "10:00",
    endTime: "11:00",
    maxPlayers: 2,
    visibility: "public",
    ...overrides,
  });

test("39. linking an accepted Play Call to a match the caller created succeeds", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const match = await makeMatch(p1);

  const linked = await linkPlayCallToMatch(pc.id, p1, match.id);
  assert.equal(linked.matchId, match.id);
});

test("40. linking is available to either Play Call participant, not just the sender", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const match = await makeMatch(p2);

  const linked = await linkPlayCallToMatch(pc.id, p2, match.id);
  assert.equal(linked.matchId, match.id);
});

test("41. a non-participant cannot link any match to the Play Call", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const match = await makeMatch(outsider);

  await assert.rejects(
    () => linkPlayCallToMatch(pc.id, outsider, match.id),
    /PLAY_CALL_NOT_ACCESSIBLE/,
  );
});

test("42. a still-pending Play Call cannot be linked to a match", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  const match = await makeMatch(p1);

  await assert.rejects(() => linkPlayCallToMatch(pc.id, p1, match.id), /PLAY_CALL_NOT_ACCEPTED/);
});

test("43. only the match's own creator can link it, even if they are a Play Call participant", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const match = await makeMatch(p1); // p1 is the creator, not p2

  await assert.rejects(() => linkPlayCallToMatch(pc.id, p2, match.id), /NOT_MATCH_CREATOR/);
});

test("44. a cancelled match cannot be linked", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const match = await makeMatch(p1);
  await cancelMatch(match.id, p1);

  await assert.rejects(() => linkPlayCallToMatch(pc.id, p1, match.id), /MATCH_CANCELLED/);
});

test("45. re-linking the same match is idempotent; linking a different match afterward is rejected", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const pc = await createPlayCall(p1, p2, { sportId: badmintonSportId });
  await acceptPlayCall(pc.id, p2);
  const matchA = await makeMatch(p1);
  const matchB = await makeMatch(p1);

  const first = await linkPlayCallToMatch(pc.id, p1, matchA.id);
  assert.equal(first.matchId, matchA.id);

  // Idempotent — linking the SAME match again is a harmless no-op.
  const again = await linkPlayCallToMatch(pc.id, p1, matchA.id);
  assert.equal(again.matchId, matchA.id);

  // A DIFFERENT match must never silently replace the link.
  await assert.rejects(() => linkPlayCallToMatch(pc.id, p1, matchB.id), /PLAY_CALL_ALREADY_LINKED/);

  const row = (await sql`SELECT match_id FROM play_calls WHERE id = ${pc.id}`)[0];
  assert.equal(row.match_id, matchA.id);
});

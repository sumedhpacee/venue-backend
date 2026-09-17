import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let deleteMyAccount;
let getUserByFirebaseUid;
let getUserIdByFirebaseUid;
let getAnyUserByFirebaseUid;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ deleteMyAccount } = await import("./profile.services.js"));
  ({ getUserByFirebaseUid, getUserIdByFirebaseUid, getAnyUserByFirebaseUid } =
    await import("./auth.service.js"));
}

// Own IDs, isolated from every other test file's fixture range.
const userA = "cccc0001-0000-0000-0000-000000000001"; // the account being deleted
const userB = "cccc0002-0000-0000-0000-000000000002"; // unrelated user — must stay untouched
const matchId = "cccc0003-0000-0000-0000-000000000003";
const allUserIds = [userA, userB];

let sportId;

const cleanup = async () => {
  await sql`DELETE FROM play_calls WHERE sender_id = ANY(${allUserIds}::uuid[]) OR recipient_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM match_join_requests WHERE requester_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM matches WHERE id = ${matchId}`;
  await sql`DELETE FROM profile_photos WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profile_playing_areas WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profile_availability WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profile_sport_skills WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM user_sports WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

const seed = async () => {
  await sql`
    INSERT INTO users (id, firebase_uid, email, phone, display_name, photo_url)
    VALUES (${userA}, 'fb-del-a', 'a@delete.test', '9100000001', 'User A', 'https://example.com/a.jpg')
  `;
  await sql`
    INSERT INTO users (id, firebase_uid, email, phone, display_name, photo_url)
    VALUES (${userB}, 'fb-del-b', 'b@delete.test', '9100000002', 'User B', 'https://example.com/b.jpg')
  `;

  const sportRows = await sql`SELECT id FROM sports LIMIT 1`;
  sportId = sportRows[0].id;

  await sql`
    INSERT INTO profiles (user_id, first_name, last_name, age, city, skill_level)
    VALUES (${userA}, 'A', 'Test', 25, 'Pune', 'Intermediate')
  `;
  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${userA}, ${sportId})`;

  // A match owned by userB, with userA holding a pending join request —
  // relationship data that userB (and PACEE) legitimately still needs
  // correct after userA deletes their account. Must NOT be touched.
  await sql`
    INSERT INTO matches (id, creator_id, sport_id, title, match_date, start_time, max_players)
    VALUES (${matchId}, ${userB}, ${sportId}, 'Test match', CURRENT_DATE + 1, '18:00', 10)
  `;
  await sql`
    INSERT INTO match_join_requests (match_id, requester_id, status)
    VALUES (${matchId}, ${userA}, 'pending')
  `;

  // Two pending Play Calls: one userA sent (must become withdrawn), one
  // userA received (must become declined) — same direction-aware handling
  // proven by blocks.service.js's createBlock.
  await sql`
    INSERT INTO play_calls (sender_id, recipient_id, sport_id, status, expires_at)
    VALUES (${userA}, ${userB}, ${sportId}, 'pending', NOW() + INTERVAL '1 day')
  `;
  await sql`
    INSERT INTO play_calls (sender_id, recipient_id, sport_id, status, expires_at)
    VALUES (${userB}, ${userA}, ${sportId}, 'pending', NOW() + INTERVAL '1 day')
  `;
};

before(async () => {
  if (!dbReachable) return;
  await cleanup();
  await seed();
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

test("deletes private preference data, de-identifies the users row, and sets deleted_at", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  await deleteMyAccount(userA);

  const userRows = await sql`SELECT * FROM users WHERE id = ${userA}`;
  const user = userRows[0];
  assert.ok(user, "the users row itself must survive — this is a soft delete");
  assert.equal(user.email, null);
  assert.equal(user.phone, null);
  assert.equal(user.photo_url, null);
  assert.equal(user.display_name, "Deleted User");
  assert.ok(user.deleted_at, "deleted_at must be set");

  const profileRows = await sql`SELECT 1 FROM profiles WHERE user_id = ${userA}`;
  assert.equal(profileRows.length, 0);

  const sportRows = await sql`SELECT 1 FROM user_sports WHERE user_id = ${userA}`;
  assert.equal(sportRows.length, 0);
});

test("resolves pending Play Calls direction-aware: outgoing withdrawn, incoming declined", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  const outgoing =
    await sql`SELECT status FROM play_calls WHERE sender_id = ${userA} AND recipient_id = ${userB}`;
  assert.equal(outgoing[0].status, "withdrawn");

  const incoming =
    await sql`SELECT status FROM play_calls WHERE sender_id = ${userB} AND recipient_id = ${userA}`;
  assert.equal(incoming[0].status, "declined");
});

test("leaves relationship/history data other users need untouched — referential integrity preserved", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  const joinRequestRows =
    await sql`SELECT status FROM match_join_requests WHERE match_id = ${matchId} AND requester_id = ${userA}`;
  assert.equal(joinRequestRows.length, 1, "the join request row must still exist");
  assert.equal(joinRequestRows[0].status, "pending");

  const matchRows =
    await sql`SELECT 1 FROM matches WHERE id = ${matchId} AND creator_id = ${userB}`;
  assert.equal(matchRows.length, 1, "userB's match must be completely unaffected");
});

test("leaves an unrelated user's own account and data fully intact", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  const userRows = await sql`SELECT deleted_at, email FROM users WHERE id = ${userB}`;
  assert.equal(userRows[0].deleted_at, null);
  assert.equal(userRows[0].email, "b@delete.test");
});

test("a deleted account can no longer be resolved by auth lookups used at login", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  const byFirebaseUid = await getUserByFirebaseUid("fb-del-a");
  assert.equal(byFirebaseUid, null);

  const idLookup = await getUserIdByFirebaseUid("fb-del-a");
  assert.equal(idLookup, null);

  const anyLookup = await getAnyUserByFirebaseUid("fb-del-a");
  assert.ok(anyLookup, "the row must still be findable via the raw lookup");
  assert.ok(anyLookup.deleted_at, "and must be flagged deleted, for syncUser's resurrection guard");
});

test("is idempotent — a second deletion attempt on the same account fails safely, not partially", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  await assert.rejects(() => deleteMyAccount(userA), /USER_NOT_FOUND/);
});

test("cannot be used to delete a different user's account — always scoped to the id passed in", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  // deleteMyAccount only ever receives req.userId at the controller layer
  // (never a client-supplied id) — this asserts the service itself has no
  // path to affect any row other than the one matching the id argument.
  await deleteMyAccount(userB);
  const userRows = await sql`SELECT deleted_at FROM users WHERE id = ${userB}`;
  assert.ok(userRows[0].deleted_at);

  const userARows = await sql`SELECT display_name FROM users WHERE id = ${userA}`;
  assert.equal(userARows[0].display_name, "Deleted User", "unchanged by userB's own deletion");
});

test("rejects deleting a nonexistent account", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");

  await assert.rejects(
    () => deleteMyAccount("99999999-9999-9999-9999-000000000099"),
    /USER_NOT_FOUND/,
  );
});

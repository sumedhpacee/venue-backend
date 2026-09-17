import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getOrCreateDmConversation;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ getOrCreateDmConversation } = await import("./chat.service.js"));
}

const userA = "33333333-3333-3333-3333-333333333333";
const userB = "44444444-4444-4444-4444-444444444444";
const userC = "55555555-5555-5555-5555-555555555555";
const userD = "66666666-6666-6666-6666-666666666666";

const cleanupUsers = async () => {
  await sql`
    DELETE FROM conversations
    WHERE id IN (
      SELECT conversation_id FROM conversation_participants
      WHERE user_id IN (${userA}, ${userB}, ${userC}, ${userD})
    )
  `;
  await sql`DELETE FROM users WHERE id IN (${userA}, ${userB}, ${userC}, ${userD})`;
};

before(async () => {
  if (!dbReachable) return;
  await cleanupUsers();
  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userA}, 'test-uid-a', 'a@chat.test')`;
  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userB}, 'test-uid-b', 'b@chat.test')`;
  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userC}, 'test-uid-c', 'c@chat.test')`;
  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userD}, 'test-uid-d', 'd@chat.test')`;
});

after(async () => {
  if (!dbReachable) return;
  await cleanupUsers();
  if (sql.end) await sql.end();
});

test(
  "creates a real conversation with both users as participants for a fresh pair",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const conversationId = await getOrCreateDmConversation(userA, userB);
    assert.ok(conversationId);

    const participants = await sql`
      SELECT user_id FROM conversation_participants WHERE conversation_id = ${conversationId}::uuid
    `;
    const ids = participants.map((r) => r.user_id).sort();
    assert.deepEqual(ids, [userA, userB].sort());
  },
);

test(
  "a second call for the same pair returns the same conversation, not a new one",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const first = await getOrCreateDmConversation(userA, userC);
    const second = await getOrCreateDmConversation(userA, userC);
    assert.equal(first, second);

    const count = await sql`
      SELECT COUNT(*)::int AS n FROM conversations c
      JOIN conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = ${userA}::uuid
      JOIN conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = ${userC}::uuid
      WHERE c.type = 'dm'
    `;
    assert.equal(count[0].n, 1);
  },
);

test(
  "argument order doesn't matter — (A,B) and (B,A) resolve to the same conversation",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const forward = await getOrCreateDmConversation(userB, userD);
    const reverse = await getOrCreateDmConversation(userD, userB);
    assert.equal(forward, reverse);
  },
);

test(
  "real concurrent first-contact calls for a never-before-seen pair converge on one conversation (regression: DM race)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // Real concurrency, not sequential calls dressed up as concurrent: both
    // calls start before either has a chance to see the other's row via
    // findDmConversation's initial SELECT. This is the exact race this
    // session found and fixed — getOrCreateDmConversation must catch the
    // unique-violation from the loser and return the winner's row, not
    // create (or crash on) a second conversation for the same pair.
    const results = await Promise.all([
      getOrCreateDmConversation(userC, userD),
      getOrCreateDmConversation(userC, userD),
      getOrCreateDmConversation(userC, userD),
      getOrCreateDmConversation(userC, userD),
    ]);

    const uniqueIds = new Set(results);
    assert.equal(
      uniqueIds.size,
      1,
      `expected all 4 concurrent calls to converge on one conversation, got: ${results.join(", ")}`,
    );

    const count = await sql`
      SELECT COUNT(*)::int AS n FROM conversations c
      JOIN conversation_participants cp1 ON cp1.conversation_id = c.id AND cp1.user_id = ${userC}::uuid
      JOIN conversation_participants cp2 ON cp2.conversation_id = c.id AND cp2.user_id = ${userD}::uuid
      WHERE c.type = 'dm'
    `;
    assert.equal(
      count[0].n,
      1,
      "the real DB must contain exactly one DM conversation for this pair",
    );
  },
);

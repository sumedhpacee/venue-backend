import { test, before, after } from "node:test";
import assert from "node:assert/strict";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getDiscoverPlayers;
let createBlock, removeBlock;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ getDiscoverPlayers } = await import("./discover.service.js"));
  ({ createBlock, removeBlock } = await import("./blocks.service.js"));
}

const viewer = "dddd0001-0000-0000-0000-000000000001";
const blockedByViewer = "dddd0002-0000-0000-0000-000000000002"; // viewer blocks them
const blockerOfViewer = "dddd0003-0000-0000-0000-000000000003"; // they block viewer
const unrelated = "dddd0004-0000-0000-0000-000000000004";

const allUserIds = [viewer, blockedByViewer, blockerOfViewer, unrelated];

const cleanup = async () => {
  await sql`DELETE FROM user_blocks WHERE blocker_id = ANY(${allUserIds}::uuid[]) OR blocked_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM player_swipes WHERE swiper_id = ANY(${allUserIds}::uuid[]) OR swipee_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM user_sports WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${allUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${allUserIds}::uuid[])`;
};

let badmintonSportId;

before(async () => {
  if (!dbReachable) return;
  await cleanup();
  badmintonSportId = (await sql`SELECT id FROM sports WHERE name = 'Badminton' LIMIT 1`)[0].id;

  for (const id of allUserIds) {
    await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-disc-" + id}, 'Test User')`;
    await sql`INSERT INTO profiles (user_id, first_name) VALUES (${id}, 'Test')`;
    await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${id}, ${badmintonSportId})`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
});

test("Discover excludes a user the viewer has blocked (Phase P11.8)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createBlock(viewer, blockedByViewer);

  const results = await getDiscoverPlayers(viewer);
  assert.ok(!results.some((p) => p.id === blockedByViewer));
  assert.ok(results.some((p) => p.id === unrelated));

  await removeBlock(viewer, blockedByViewer);
});

test("Discover excludes a user who has blocked the viewer, even though the viewer never blocked them", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  await createBlock(blockerOfViewer, viewer);

  const results = await getDiscoverPlayers(viewer);
  assert.ok(!results.some((p) => p.id === blockerOfViewer));

  await removeBlock(blockerOfViewer, viewer);
});

test("Discover shows an unblocked user normally (regression check)", async (t) => {
  if (!dbReachable) return t.skip("DB not reachable");
  const results = await getDiscoverPlayers(viewer);
  assert.ok(results.some((p) => p.id === unrelated));
  assert.ok(results.some((p) => p.id === blockedByViewer)); // no active block right now
});

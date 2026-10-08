import { test, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getProfilePlayingAreas,
  addProfilePlayingArea,
  updateProfilePlayingArea,
  deleteProfilePlayingArea,
  reorderProfilePlayingAreas,
  getProfilePhotos,
  addProfilePhotos,
  getProfilePhotoUrl,
  updateProfilePhotoUrl;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    getProfilePlayingAreas,
    addProfilePlayingArea,
    updateProfilePlayingArea,
    deleteProfilePlayingArea,
    reorderProfilePlayingAreas,
    getProfilePhotos,
    addProfilePhotos,
    getProfilePhotoUrl,
    updateProfilePhotoUrl,
  } = await import("./profile.services.js"));
}

const testUserIds = [];
let userCounter = 0;

/** Creates a fresh test user and tracks it for cleanup. */
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `dddd${hex}-dddd-${hex}-dddd-${hex}dddd${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-areas-" + id}, 'Test User')`;
  return id;
};

const KHARADI = { name: "Kharadi", latitude: 18.553, longitude: 73.947 };
const VIMAN_NAGAR = { name: "Viman Nagar", latitude: 18.567, longitude: 73.914 };
const HINJEWADI = { name: "Hinjewadi", latitude: 18.591, longitude: 73.738 };

after(async () => {
  if (!dbReachable || testUserIds.length === 0) return;
  await sql`DELETE FROM profile_playing_areas WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profile_photos WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

test(
  "a user with no playing areas gets an empty list",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const areas = await getProfilePlayingAreas(userId);
    assert.deepEqual(areas, []);
  },
);

test(
  "adding the first area uses position 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const area = await addProfilePlayingArea(userId, KHARADI);
    assert.equal(area.position, 0);
    assert.equal(area.name, "Kharadi");
    assert.equal(area.latitude, 18.553);
    assert.equal(area.longitude, 73.947);
    assert.ok(area.id);
  },
);

test(
  "adding multiple areas appends correctly without overwriting existing positions",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI);
    const a2 = await addProfilePlayingArea(userId, VIMAN_NAGAR);
    const a3 = await addProfilePlayingArea(userId, HINJEWADI);
    assert.deepEqual([a1.position, a2.position, a3.position], [0, 1, 2]);
  },
);

test(
  "GET returns areas ordered by position ascending",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfilePlayingArea(userId, KHARADI);
    await addProfilePlayingArea(userId, VIMAN_NAGAR);
    const areas = await getProfilePlayingAreas(userId);
    assert.deepEqual(
      areas.map((a) => a.position),
      [0, 1],
    );
    assert.deepEqual(
      areas.map((a) => a.name),
      ["Kharadi", "Viman Nagar"],
    );
  },
);

test(
  "a valid partial update changes only the provided fields",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfilePlayingArea(userId, KHARADI);

    const updated = await updateProfilePlayingArea(userId, created.id, { name: "Kharadi Central" });
    assert.equal(updated.name, "Kharadi Central");
    assert.equal(updated.latitude, KHARADI.latitude, "unspecified latitude must be unchanged");
    assert.equal(updated.longitude, KHARADI.longitude, "unspecified longitude must be unchanged");
  },
);

test(
  "update is ownership-safe — a non-owner's update attempt returns null (not found)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const created = await addProfilePlayingArea(ownerId, KHARADI);

    const result = await updateProfilePlayingArea(otherId, created.id, { name: "Hijacked" });
    assert.equal(result, null);

    const stillOriginal = await getProfilePlayingAreas(ownerId);
    assert.equal(stillOriginal[0].name, "Kharadi");
  },
);

test(
  "delete is ownership-safe — a non-owner cannot delete another user's area",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const created = await addProfilePlayingArea(ownerId, KHARADI);

    const deleted = await deleteProfilePlayingArea(otherId, created.id);
    assert.equal(deleted, false);

    const stillThere = await getProfilePlayingAreas(ownerId);
    assert.equal(stillThere.length, 1);
  },
);

test(
  "delete removes the row and normalizes remaining positions to stay contiguous from 0",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI); // position 0
    const a2 = await addProfilePlayingArea(userId, VIMAN_NAGAR); // position 1
    const a3 = await addProfilePlayingArea(userId, HINJEWADI); // position 2

    const deleted = await deleteProfilePlayingArea(userId, a2.id);
    assert.equal(deleted, true);

    const remaining = await getProfilePlayingAreas(userId);
    assert.equal(remaining.length, 2);
    assert.deepEqual(
      remaining.map((a) => a.id),
      [a1.id, a3.id],
    );
    assert.deepEqual(
      remaining.map((a) => a.position),
      [0, 1],
      "positions must be renumbered contiguously, not left as [0, 2]",
    );
  },
);

test(
  "reorder persists the new positions",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI);
    const a2 = await addProfilePlayingArea(userId, VIMAN_NAGAR);
    const a3 = await addProfilePlayingArea(userId, HINJEWADI);

    const reordered = await reorderProfilePlayingAreas(userId, [a3.id, a1.id, a2.id]);
    assert.deepEqual(
      reordered.map((a) => a.id),
      [a3.id, a1.id, a2.id],
    );
    assert.deepEqual(
      reordered.map((a) => a.position),
      [0, 1, 2],
    );
  },
);

test(
  "reorder is idempotent",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI);
    const a2 = await addProfilePlayingArea(userId, VIMAN_NAGAR);
    const order = [a2.id, a1.id];

    const first = await reorderProfilePlayingAreas(userId, order);
    const second = await reorderProfilePlayingAreas(userId, order);
    assert.deepEqual(
      first.map((a) => a.id),
      second.map((a) => a.id),
    );
  },
);

test(
  "reorder rejects an empty order",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfilePlayingArea(userId, KHARADI);
    await assert.rejects(
      () => reorderProfilePlayingAreas(userId, []),
      (err) => {
        assert.equal(err.message, "EMPTY_ORDER");
        return true;
      },
    );
  },
);

test(
  "reorder rejects duplicate ids",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI);
    await addProfilePlayingArea(userId, VIMAN_NAGAR);
    await assert.rejects(
      () => reorderProfilePlayingAreas(userId, [a1.id, a1.id]),
      (err) => {
        assert.equal(err.message, "DUPLICATE_IDS");
        return true;
      },
    );
  },
);

test(
  "reorder rejects a foreign area id",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const otherId = await makeUser();
    const mine = await addProfilePlayingArea(userId, KHARADI);
    const theirs = await addProfilePlayingArea(otherId, VIMAN_NAGAR);

    await assert.rejects(
      () => reorderProfilePlayingAreas(userId, [mine.id, theirs.id]),
      (err) => {
        assert.equal(err.message, "FOREIGN_ID");
        return true;
      },
    );
  },
);

test(
  "reorder rejects an incomplete set",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const a1 = await addProfilePlayingArea(userId, KHARADI);
    await addProfilePlayingArea(userId, VIMAN_NAGAR);

    await assert.rejects(
      () => reorderProfilePlayingAreas(userId, [a1.id]),
      (err) => {
        assert.equal(err.message, "INCOMPLETE_SET");
        return true;
      },
    );
  },
);

test(
  "a latitude at the exact valid boundary (90) is accepted by the DB CHECK constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const area = await addProfilePlayingArea(userId, {
      name: "North Pole-ish",
      latitude: 90,
      longitude: 0,
    });
    assert.equal(area.latitude, 90);
  },
);

test(
  "an out-of-range latitude is rejected by the DB CHECK constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () => addProfilePlayingArea(userId, { name: "Invalid", latitude: 91, longitude: 0 }),
      (err) => {
        assert.equal(err.code, "23514"); // check_violation
        return true;
      },
    );
  },
);

test(
  "an out-of-range longitude is rejected by the DB CHECK constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () => addProfilePlayingArea(userId, { name: "Invalid", latitude: 0, longitude: 181 }),
      (err) => {
        assert.equal(err.code, "23514"); // check_violation
        return true;
      },
    );
  },
);

test(
  "a null name is rejected by the DB NOT NULL constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () => addProfilePlayingArea(userId, { name: null, latitude: 0, longitude: 0 }),
      (err) => {
        assert.equal(err.code, "23502"); // not_null_violation
        return true;
      },
    );
  },
);

test(
  "user isolation — one user's areas are never returned for another user",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userA = await makeUser();
    const userB = await makeUser();
    await addProfilePlayingArea(userA, KHARADI);
    await addProfilePlayingArea(userB, VIMAN_NAGAR);

    const areasA = await getProfilePlayingAreas(userA);
    const areasB = await getProfilePlayingAreas(userB);
    assert.equal(areasA.length, 1);
    assert.equal(areasB.length, 1);
    assert.equal(areasA[0].name, "Kharadi");
    assert.equal(areasB[0].name, "Viman Nagar");
  },
);

test(
  "existing avatar and gallery behavior on the same user are unaffected by playing areas",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();

    await updateProfilePhotoUrl(userId, "https://cdn/avatar.jpg");
    await addProfilePhotos(userId, [{ photoUrl: "https://cdn/g1.jpg", publicId: "g1" }]);
    await addProfilePlayingArea(userId, KHARADI);

    assert.equal(await getProfilePhotoUrl(userId), "https://cdn/avatar.jpg");
    const photos = await getProfilePhotos(userId);
    assert.equal(photos.length, 1);
    const areas = await getProfilePlayingAreas(userId);
    assert.equal(areas.length, 1);
  },
);

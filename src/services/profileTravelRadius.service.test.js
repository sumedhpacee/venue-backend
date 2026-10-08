import { test, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getFullProfile,
  updateProfileFields,
  getProfilePlayingAreas,
  addProfilePlayingArea,
  getProfilePhotos,
  addProfilePhotos,
  getReliabilityScore;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    getFullProfile,
    updateProfileFields,
    getProfilePlayingAreas,
    addProfilePlayingArea,
    getProfilePhotos,
    addProfilePhotos,
    getReliabilityScore,
  } = await import("./profile.services.js"));
}

const testUserIds = [];
let userCounter = 0;

/** Creates a fresh test user and tracks it for cleanup. */
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `bbbb${hex}-bbbb-${hex}-bbbb-${hex}bbbb${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-radius-" + id}, 'Test User')`;
  return id;
};

after(async () => {
  if (!dbReachable || testUserIds.length === 0) return;
  await sql`DELETE FROM profile_playing_areas WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profile_photos WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM match_attendance WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

test(
  "a user who never set a radius has travelRadiusKm: null on GET /profile/me",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const profile = await getFullProfile(userId);
    assert.equal(profile.travelRadiusKm, null);
  },
);

test(
  "a valid radius can be saved and is returned by GET /profile/me as a real number",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await updateProfileFields(userId, { travelRadiusKm: 15 });
    const profile = await getFullProfile(userId);
    assert.equal(profile.travelRadiusKm, 15);
    assert.equal(
      typeof profile.travelRadiusKm,
      "number",
      "must not leak the raw NUMERIC string type",
    );
  },
);

test(
  "updating the radius replaces the previous value",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await updateProfileFields(userId, { travelRadiusKm: 15 });
    await updateProfileFields(userId, { travelRadiusKm: 25.5 });
    const profile = await getFullProfile(userId);
    assert.equal(profile.travelRadiusKm, 25.5);
  },
);

test(
  "omitting travelRadiusKm during an unrelated update does not erase the existing radius",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await updateProfileFields(userId, { travelRadiusKm: 20 });

    // Update a completely unrelated field, travelRadiusKm not mentioned at all.
    await updateProfileFields(userId, { bio: "Loves badminton" });

    const profile = await getFullProfile(userId);
    assert.equal(profile.travelRadiusKm, 20, "must be preserved, not erased by omission");
    assert.equal(profile.bio, "Loves badminton");
  },
);

test(
  "the DB CHECK constraint rejects zero even if something bypasses controller validation",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () => updateProfileFields(userId, { travelRadiusKm: 0 }),
      (err) => {
        assert.equal(err.code, "23514"); // check_violation
        return true;
      },
    );
  },
);

test(
  "the DB CHECK constraint rejects a negative value",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () => updateProfileFields(userId, { travelRadiusKm: -5 }),
      (err) => {
        assert.equal(err.code, "23514");
        return true;
      },
    );
  },
);

test(
  "user isolation — one user's radius is never visible on another user's profile",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userA = await makeUser();
    const userB = await makeUser();
    await updateProfileFields(userA, { travelRadiusKm: 10 });

    const profileA = await getFullProfile(userA);
    const profileB = await getFullProfile(userB);
    assert.equal(profileA.travelRadiusKm, 10);
    assert.equal(profileB.travelRadiusKm, null);
  },
);

test(
  "existing profile fields (firstName, city, latitude, longitude) are unaffected by setting a radius",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await updateProfileFields(userId, {
      firstName: "Asha",
      city: "Pune",
      latitude: 18.52,
      longitude: 73.85,
    });
    await updateProfileFields(userId, { travelRadiusKm: 12 });

    const profile = await getFullProfile(userId);
    assert.equal(profile.firstName, "Asha");
    assert.equal(profile.city, "Pune");
    assert.equal(profile.latitude, 18.52);
    assert.equal(profile.longitude, 73.85);
    assert.equal(profile.travelRadiusKm, 12);
  },
);

test(
  "existing playing areas, gallery, and reliability behavior on the same user are unaffected by travel radius",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();

    await addProfilePlayingArea(userId, { name: "Kharadi", latitude: 18.553, longitude: 73.947 });
    await addProfilePhotos(userId, [{ photoUrl: "https://cdn/g1.jpg", publicId: "g1" }]);
    const scoreBefore = await getReliabilityScore(userId);

    await updateProfileFields(userId, { travelRadiusKm: 30 });

    const areas = await getProfilePlayingAreas(userId);
    const photos = await getProfilePhotos(userId);
    const scoreAfter = await getReliabilityScore(userId);

    assert.equal(areas.length, 1);
    assert.equal(photos.length, 1);
    assert.equal(scoreAfter, scoreBefore);

    const profile = await getFullProfile(userId);
    assert.equal(profile.travelRadiusKm, 30);
  },
);

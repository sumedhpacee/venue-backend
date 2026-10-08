import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getPublicProfile;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ getPublicProfile } = await import("./profile.services.js"));
}

const userId1 = "33333333-3333-3333-3333-333333333333";
const userId2 = "44444444-4444-4444-4444-444444444444";
const nonexistentUserId = "99999999-9999-9999-9999-999999999999";

before(async () => {
  if (!dbReachable) return;

  await sql`DELETE FROM user_sports WHERE user_id IN (${userId1}, ${userId2})`;
  await sql`DELETE FROM profiles WHERE user_id IN (${userId1}, ${userId2})`;
  await sql`DELETE FROM users WHERE id IN (${userId1}, ${userId2})`;

  await sql`
    INSERT INTO users (id, firebase_uid, email, phone, display_name)
    VALUES (${userId1}, 'test-uid-profile-1', 'private1@profile.test', '9000000001', 'Fallback Name')
  `;
  await sql`
    INSERT INTO users (id, firebase_uid, email, phone, display_name)
    VALUES (${userId2}, 'test-uid-profile-2', 'private2@profile.test', '9000000002', 'Fallback Name 2')
  `;

  await sql`
    INSERT INTO profiles (user_id, first_name, last_name, age, city, bio, skill_level, reliability_score, respect_score, matches_played, photo_url)
    VALUES (${userId1}, 'Public', 'Player', 27, 'Pune', 'Loves badminton', 'Intermediate', 88.5, 4.2, 12, 'https://example.com/photo.jpg')
  `;

  const sportRows = await sql`SELECT id FROM sports WHERE name = 'Badminton' LIMIT 1`;
  if (sportRows[0]) {
    await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${userId1}, ${sportRows[0].id})`;
  }
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM user_sports WHERE user_id IN (${userId1}, ${userId2})`;
  await sql`DELETE FROM profiles WHERE user_id IN (${userId1}, ${userId2})`;
  await sql`DELETE FROM users WHERE id IN (${userId1}, ${userId2})`;
});

test(
  "getPublicProfile returns only safe public fields for a valid target user",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const profile = await getPublicProfile(userId1);
    assert.ok(profile, "profile should be found");

    assert.equal(profile.id, userId1);
    assert.equal(profile.displayName, "Public Player");
    assert.equal(profile.city, "Pune");
    assert.equal(profile.bio, "Loves badminton");
    assert.equal(profile.skillLevel, "Intermediate");
    assert.equal(profile.age, 27);
    assert.deepEqual(profile.sports, ["Badminton"]);
    assert.equal(profile.reliabilityScore, 88.5);
    assert.equal(profile.matchesPlayed, 12);

    // IDOR/privacy boundary: no private/sensitive field must ever be present
    // on the object, regardless of which target id was requested.
    const forbiddenKeys = [
      "email",
      "phone",
      "firebaseUid",
      "firebase_uid",
      "password",
      "passwordHash",
      "walletBalance",
      "wallet_balance",
      "bookings",
      "onboardingStep",
      "onboarding_step",
      "authToken",
    ];
    for (const key of forbiddenKeys) {
      assert.equal(
        Object.prototype.hasOwnProperty.call(profile, key),
        false,
        `public profile must never include "${key}"`,
      );
    }
  },
);

test(
  "getPublicProfile is IDOR-safe: requesting a different valid user id returns only that user's own public fields, never a mix or private data",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const profile = await getPublicProfile(userId2);
    assert.ok(profile);
    assert.equal(profile.id, userId2);
    // userId2 has no profiles row — falls back to users.display_name, and all
    // profile-only fields come back as safe empty/default values, never
    // leaking userId1's data or any private column.
    assert.equal(profile.displayName, "Fallback Name 2");
    assert.equal(profile.city, "");
    assert.equal(profile.bio, "");
    assert.deepEqual(profile.sports, []);
  },
);

test(
  "getPublicProfile returns null for a nonexistent user id (no error leak, no data leak)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const profile = await getPublicProfile(nonexistentUserId);
    assert.equal(profile, null);
  },
);

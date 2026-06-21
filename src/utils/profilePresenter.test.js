import { test } from "node:test";
import assert from "node:assert/strict";
import { toPublicProfile } from "./profilePresenter.js";

const row = {
  user_id: "u1",
  display_name: "fallback name",
  photo_url: "http://img/1.png",
  first_name: "Ravi",
  last_name: "Sharma",
  age: 27,
  city: "Pune",
  bio: "Weekend striker",
  skill_level: "intermediate",
  reliability_score: 92,
  respect_score: 4.6,
  matches_played: 18,
  // private fields that must NOT leak:
  email: "ravi@example.com",
  phone: "+910000000000",
  firebase_uid: "fb-123",
};
const sportsRows = [{ name: "Football" }, { name: "Badminton" }];

test("maps public fields to camelCase", () => {
  const p = toPublicProfile(row, sportsRows);
  assert.equal(p.id, "u1");
  assert.equal(p.displayName, "Ravi Sharma");
  assert.equal(p.city, "Pune");
  assert.equal(p.reliabilityScore, 92);
  assert.deepEqual(p.sports, ["Football", "Badminton"]);
});

test("never leaks private fields", () => {
  const p = toPublicProfile(row, sportsRows);
  assert.equal("email" in p, false);
  assert.equal("phone" in p, false);
  assert.equal("firebaseUid" in p, false);
  assert.equal("firebase_uid" in p, false);
});

test("falls back to display_name and applies defaults", () => {
  const p = toPublicProfile(
    { user_id: "u2", display_name: "Solo", first_name: null, last_name: null },
    [],
  );
  assert.equal(p.displayName, "Solo");
  assert.equal(p.reliabilityScore, 0);
  assert.equal(p.respectScore, 0);
  assert.equal(p.matchesPlayed, 0);
  assert.deepEqual(p.sports, []);
});

test("returns null for null row", () => {
  assert.equal(toPublicProfile(null, []), null);
});

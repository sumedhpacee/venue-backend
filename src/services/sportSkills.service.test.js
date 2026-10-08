import { test, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getProfileSportSkills, upsertProfileSportSkill, deleteProfileSportSkill, replaceUserSports;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ getProfileSportSkills, upsertProfileSportSkill, deleteProfileSportSkill, replaceUserSports } =
    await import("./profile.services.js"));
}

const testUserIds = [];
let userCounter = 0;

/** Creates a fresh test user and tracks it for cleanup. */
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `aaaa${hex}-aaaa-${hex}-aaaa-${hex}aaaa${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-skills-" + id}, 'Test User')`;
  return id;
};

/** Real sport id lookup — sport-specific skills reference the actual seeded sports table. */
const getSportId = async (name) => {
  const rows = await sql`SELECT id FROM sports WHERE name = ${name} LIMIT 1`;
  return rows[0].id;
};

/** Directly inserts a user_sports membership row (the precondition for rating a sport). */
const selectSport = async (userId, sportId) => {
  await sql`INSERT INTO user_sports (user_id, sport_id) VALUES (${userId}, ${sportId}) ON CONFLICT DO NOTHING`;
};

after(async () => {
  if (!dbReachable || testUserIds.length === 0) return;
  await sql`DELETE FROM profile_sport_skills WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM user_sports WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

const skip = !dbReachable && "test DB not reachable — run `npm run test:db:up` first";

// ─── GET ────────────────────────────────────────────────────────────────

test("GET returns an empty array for a user with no sport skills", { skip }, async () => {
  const userId = await makeUser();
  const skills = await getProfileSportSkills(userId);
  assert.deepEqual(skills, []);
});

test("GET returns the user's saved sport skills, including sport name", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  await selectSport(userId, badmintonId);
  await upsertProfileSportSkill(userId, badmintonId, "intermediate");

  const skills = await getProfileSportSkills(userId);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].sportId, badmintonId);
  assert.equal(skills[0].sportName, "Badminton");
  assert.equal(skills[0].skillLevel, "intermediate");
});

test("GET never returns another user's sport skills", { skip }, async () => {
  const userA = await makeUser();
  const userB = await makeUser();
  const badmintonId = await getSportId("Badminton");
  const tennisId = await getSportId("Tennis");
  await selectSport(userA, badmintonId);
  await selectSport(userB, tennisId);
  await upsertProfileSportSkill(userA, badmintonId, "intermediate");
  await upsertProfileSportSkill(userB, tennisId, "beginner");

  const skillsA = await getProfileSportSkills(userA);
  const skillsB = await getProfileSportSkills(userB);
  assert.equal(skillsA.length, 1);
  assert.equal(skillsA[0].sportName, "Badminton");
  assert.equal(skillsB.length, 1);
  assert.equal(skillsB[0].sportName, "Tennis");
});

// ─── PUT (upsert) ───────────────────────────────────────────────────────

test("PUT creates a new sport skill", { skip }, async () => {
  const userId = await makeUser();
  const footballId = await getSportId("Football");
  await selectSport(userId, footballId);

  const skill = await upsertProfileSportSkill(userId, footballId, "advanced");
  assert.equal(skill.sportId, footballId);
  assert.equal(skill.sportName, "Football");
  assert.equal(skill.skillLevel, "advanced");
});

test("PUT on an existing sport skill updates it in place, not a duplicate", { skip }, async () => {
  const userId = await makeUser();
  const tennisId = await getSportId("Tennis");
  await selectSport(userId, tennisId);

  await upsertProfileSportSkill(userId, tennisId, "beginner");
  const updated = await upsertProfileSportSkill(userId, tennisId, "advanced");
  assert.equal(updated.skillLevel, "advanced");

  const skills = await getProfileSportSkills(userId);
  assert.equal(skills.length, 1, "must never create a duplicate row for the same (user, sport)");
  assert.equal(skills[0].skillLevel, "advanced");
});

test("PUT rejects an invalid skill level via the DB CHECK constraint", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  await selectSport(userId, badmintonId);

  await assert.rejects(
    () => upsertProfileSportSkill(userId, badmintonId, "expert"),
    (err) => {
      assert.equal(err.code, "23514"); // check_violation
      return true;
    },
  );
});

test("PUT rejects a nonexistent sport id", { skip }, async () => {
  const userId = await makeUser();
  await assert.rejects(
    () => upsertProfileSportSkill(userId, 999999, "beginner"),
    (err) => {
      assert.equal(err.message, "SPORT_NOT_FOUND");
      return true;
    },
  );
});

test("PUT rejects a sport the user has not selected", { skip }, async () => {
  const userId = await makeUser();
  const basketballId = await getSportId("Basketball");
  // Deliberately not calling selectSport — sport exists, but isn't in this user's Sports list.

  await assert.rejects(
    () => upsertProfileSportSkill(userId, basketballId, "beginner"),
    (err) => {
      assert.equal(err.message, "SPORT_NOT_SELECTED");
      return true;
    },
  );
});

test("a rejected PUT (unselected sport) leaves no partial state", { skip }, async () => {
  const userId = await makeUser();
  const swimmingId = await getSportId("Swimming");

  await assert.rejects(() => upsertProfileSportSkill(userId, swimmingId, "beginner"));

  const skills = await getProfileSportSkills(userId);
  assert.deepEqual(skills, [], "a failed upsert must not leave a row behind");
});

// ─── DELETE ─────────────────────────────────────────────────────────────

test("DELETE removes the sport skill", { skip }, async () => {
  const userId = await makeUser();
  const cricketId = await getSportId("Cricket");
  await selectSport(userId, cricketId);
  await upsertProfileSportSkill(userId, cricketId, "intermediate");

  const deleted = await deleteProfileSportSkill(userId, cricketId);
  assert.equal(deleted, true);
  assert.deepEqual(await getProfileSportSkills(userId), []);
});

test("DELETE does not remove the sport from user_sports", { skip }, async () => {
  const userId = await makeUser();
  const cricketId = await getSportId("Cricket");
  await selectSport(userId, cricketId);
  await upsertProfileSportSkill(userId, cricketId, "intermediate");

  await deleteProfileSportSkill(userId, cricketId);

  const membership = await sql`
    SELECT 1 FROM user_sports WHERE user_id = ${userId} AND sport_id = ${cricketId}
  `;
  assert.equal(
    membership.length,
    1,
    "user_sports membership must survive deleting the skill rating",
  );
});

test(
  "DELETE is ownership-safe — a non-owner cannot delete another user's sport skill",
  { skip },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const volleyballId = await getSportId("Volleyball");
    await selectSport(ownerId, volleyballId);
    await upsertProfileSportSkill(ownerId, volleyballId, "beginner");

    const deleted = await deleteProfileSportSkill(otherId, volleyballId);
    assert.equal(deleted, false);

    const stillThere = await getProfileSportSkills(ownerId);
    assert.equal(stillThere.length, 1);
  },
);

// ─── Sport removal cleanup (replaceUserSports) ─────────────────────────

test("removing a sport via replaceUserSports also removes its sport skill", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  const tennisId = await getSportId("Tennis");
  await replaceUserSports(userId, ["Badminton", "Tennis"]);
  await upsertProfileSportSkill(userId, badmintonId, "intermediate");
  await upsertProfileSportSkill(userId, tennisId, "beginner");

  // Drop Tennis from the sports list — Badminton retained.
  await replaceUserSports(userId, ["Badminton"]);

  const skills = await getProfileSportSkills(userId);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].sportName, "Badminton");

  const membership = await sql`
    SELECT 1 FROM user_sports WHERE user_id = ${userId} AND sport_id = ${tennisId}
  `;
  assert.equal(membership.length, 0, "Tennis membership itself must also be gone");
});

test("retaining a sport across a replaceUserSports call retains its skill", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  await replaceUserSports(userId, ["Badminton"]);
  await upsertProfileSportSkill(userId, badmintonId, "advanced");

  // Re-save the same sports list (as Edit Profile would on an unrelated field change).
  await replaceUserSports(userId, ["Badminton"]);

  const skills = await getProfileSportSkills(userId);
  assert.equal(skills.length, 1);
  assert.equal(
    skills[0].skillLevel,
    "advanced",
    "an untouched sport's rating must survive a re-save",
  );
});

test("multiple sports: removing one leaves the other two skills intact", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  const tennisId = await getSportId("Tennis");
  const footballId = await getSportId("Football");
  await replaceUserSports(userId, ["Badminton", "Tennis", "Football"]);
  await upsertProfileSportSkill(userId, badmintonId, "intermediate");
  await upsertProfileSportSkill(userId, tennisId, "beginner");
  await upsertProfileSportSkill(userId, footballId, "advanced");

  // Remove Football only.
  await replaceUserSports(userId, ["Badminton", "Tennis"]);

  const skills = await getProfileSportSkills(userId);
  assert.equal(skills.length, 2);
  const bySport = Object.fromEntries(skills.map((s) => [s.sportName, s.skillLevel]));
  assert.equal(bySport.Badminton, "intermediate");
  assert.equal(bySport.Tennis, "beginner");
  assert.equal(bySport.Football, undefined);
});

test(
  "replaceUserSports cleanup is atomic — the resulting state is fully consistent, never partial",
  { skip },
  async () => {
    const userId = await makeUser();
    const badmintonId = await getSportId("Badminton");
    const tennisId = await getSportId("Tennis");
    const footballId = await getSportId("Football");
    await replaceUserSports(userId, ["Badminton", "Tennis", "Football"]);
    await upsertProfileSportSkill(userId, badmintonId, "intermediate");
    await upsertProfileSportSkill(userId, tennisId, "beginner");
    await upsertProfileSportSkill(userId, footballId, "advanced");

    // Drop all three sports in one call — membership AND all three skills
    // must be gone together, not left in a mixed state.
    await replaceUserSports(userId, []);

    const skills = await getProfileSportSkills(userId);
    assert.deepEqual(skills, []);
    const membership = await sql`SELECT sport_id FROM user_sports WHERE user_id = ${userId}`;
    assert.deepEqual(membership, []);
  },
);

// ─── Database constraints ──────────────────────────────────────────────

test("UNIQUE(user_id, sport_id) constraint rejects a raw duplicate insert", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  await selectSport(userId, badmintonId);

  await sql`
    INSERT INTO profile_sport_skills (user_id, sport_id, skill_level)
    VALUES (${userId}, ${badmintonId}, 'beginner')
  `;

  await assert.rejects(
    async () => {
      await sql`
        INSERT INTO profile_sport_skills (user_id, sport_id, skill_level)
        VALUES (${userId}, ${badmintonId}, 'advanced')
      `;
    },
    (err) => {
      assert.equal(err.code, "23505"); // unique_violation
      return true;
    },
  );
});

test("CHECK constraint rejects a skill_level outside the enum via raw SQL", { skip }, async () => {
  const userId = await makeUser();
  const badmintonId = await getSportId("Badminton");
  await selectSport(userId, badmintonId);

  await assert.rejects(
    async () => {
      await sql`
        INSERT INTO profile_sport_skills (user_id, sport_id, skill_level)
        VALUES (${userId}, ${badmintonId}, 'Beginner')
      `;
    },
    (err) => {
      assert.equal(err.code, "23514"); // check_violation — capitalized value is not in the enum
      return true;
    },
  );
});

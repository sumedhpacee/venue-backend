import { test, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for why this must run before importing db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getProfileAvailability,
  addProfileAvailabilityWindow,
  updateProfileAvailabilityWindow,
  deleteProfileAvailabilityWindow,
  getProfilePlayingAreas,
  addProfilePlayingArea,
  getProfilePhotos,
  addProfilePhotos,
  getReliabilityScore,
  getFullProfile,
  updateProfileFields;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({
    getProfileAvailability,
    addProfileAvailabilityWindow,
    updateProfileAvailabilityWindow,
    deleteProfileAvailabilityWindow,
    getProfilePlayingAreas,
    addProfilePlayingArea,
    getProfilePhotos,
    addProfilePhotos,
    getReliabilityScore,
    getFullProfile,
    updateProfileFields,
  } = await import("./profile.services.js"));
}

const testUserIds = [];
let userCounter = 0;

/** Creates a fresh test user and tracks it for cleanup. */
const makeUser = async () => {
  userCounter += 1;
  const hex = userCounter.toString(16).padStart(4, "0");
  const id = `9999${hex}-9999-${hex}-9999-${hex}9999${hex}`;
  testUserIds.push(id);
  await sql`INSERT INTO users (id, firebase_uid, display_name) VALUES (${id}, ${"fb-avail-" + id}, 'Test User')`;
  return id;
};

const MONDAY = 1;
const TUESDAY = 2;

after(async () => {
  if (!dbReachable || testUserIds.length === 0) return;
  await sql`DELETE FROM profile_availability WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profile_playing_areas WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profile_photos WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM match_attendance WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM profiles WHERE user_id = ANY(${testUserIds}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${testUserIds}::uuid[])`;
});

test(
  "a user with no availability windows gets an empty list",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const windows = await getProfileAvailability(userId);
    assert.deepEqual(windows, []);
  },
);

test(
  "adding the first window persists it",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const window = await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });
    assert.equal(window.dayOfWeek, MONDAY);
    assert.ok(window.id);
  },
);

test(
  "windows can be added across multiple different days",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: TUESDAY,
      startTime: "08:00",
      endTime: "10:00",
    });
    const windows = await getProfileAvailability(userId);
    assert.equal(windows.length, 2);
    assert.deepEqual(
      windows.map((w) => w.dayOfWeek),
      [MONDAY, TUESDAY],
    );
  },
);

test(
  "multiple non-overlapping windows are allowed on the same day",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "07:00",
      endTime: "09:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });
    const windows = await getProfileAvailability(userId);
    assert.equal(windows.length, 2);
  },
);

test(
  "GET orders by day_of_week ascending, then start_time ascending",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    // Intentionally added out of order.
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: TUESDAY,
      startTime: "08:00",
      endTime: "10:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "07:00",
      endTime: "09:00",
    });

    const windows = await getProfileAvailability(userId);
    assert.deepEqual(
      windows.map((w) => `${w.dayOfWeek}-${w.startTime}`),
      ["1-07:00:00", "1-19:00:00", "2-08:00:00"],
    );
  },
);

test(
  "a valid partial update changes only the provided fields",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    const updated = await updateProfileAvailabilityWindow(userId, created.id, { endTime: "21:00" });
    assert.equal(updated.endTime, "21:00:00");
    assert.equal(updated.startTime, "19:00:00", "unspecified startTime must be unchanged");
    assert.equal(updated.dayOfWeek, MONDAY, "unspecified dayOfWeek must be unchanged");
  },
);

test(
  "update is ownership-safe — a non-owner's update attempt returns null (not found)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const created = await addProfileAvailabilityWindow(ownerId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    const result = await updateProfileAvailabilityWindow(otherId, created.id, { endTime: "23:00" });
    assert.equal(result, null);

    const stillOriginal = await getProfileAvailability(ownerId);
    assert.equal(stillOriginal[0].endTime, "22:00:00");
  },
);

test(
  "delete is ownership-safe — a non-owner cannot delete another user's window",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const ownerId = await makeUser();
    const otherId = await makeUser();
    const created = await addProfileAvailabilityWindow(ownerId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    const deleted = await deleteProfileAvailabilityWindow(otherId, created.id);
    assert.equal(deleted, false);

    const stillThere = await getProfileAvailability(ownerId);
    assert.equal(stillThere.length, 1);
  },
);

test(
  "user isolation — one user's windows are never returned for another user",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userA = await makeUser();
    const userB = await makeUser();
    await addProfileAvailabilityWindow(userA, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    const windowsA = await getProfileAvailability(userA);
    const windowsB = await getProfileAvailability(userB);
    assert.equal(windowsA.length, 1);
    assert.equal(windowsB.length, 0);
  },
);

test(
  "delete removes the window",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    const created = await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });
    const deleted = await deleteProfileAvailabilityWindow(userId, created.id);
    assert.equal(deleted, true);
    assert.deepEqual(await getProfileAvailability(userId), []);
  },
);

test(
  "the DB CHECK constraint rejects an invalid day_of_week (bypassing controller validation)",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () =>
        addProfileAvailabilityWindow(userId, {
          dayOfWeek: 7,
          startTime: "19:00",
          endTime: "22:00",
        }),
      (err) => {
        assert.equal(err.code, "23514"); // check_violation
        return true;
      },
    );
  },
);

test(
  "the DB CHECK constraint rejects a malformed/negative day_of_week",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(() =>
      addProfileAvailabilityWindow(userId, { dayOfWeek: -1, startTime: "19:00", endTime: "22:00" }),
    );
  },
);

test(
  "equal start/end time is rejected by the DB CHECK constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () =>
        addProfileAvailabilityWindow(userId, {
          dayOfWeek: MONDAY,
          startTime: "19:00",
          endTime: "19:00",
        }),
      (err) => {
        assert.equal(err.code, "23514");
        return true;
      },
    );
  },
);

test(
  "an overnight range (end before start) is rejected by the DB CHECK constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await assert.rejects(
      () =>
        addProfileAvailabilityWindow(userId, {
          dayOfWeek: MONDAY,
          startTime: "23:00",
          endTime: "01:00",
        }),
      (err) => {
        assert.equal(err.code, "23514");
        return true;
      },
    );
  },
);

test(
  "overlapping windows on the same day are rejected with a clean OVERLAP error",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "18:00",
      endTime: "20:00",
    });

    await assert.rejects(
      () =>
        addProfileAvailabilityWindow(userId, {
          dayOfWeek: MONDAY,
          startTime: "19:00",
          endTime: "21:00",
        }),
      (err) => {
        assert.equal(err.message, "OVERLAP");
        return true;
      },
    );
  },
);

test(
  "adjacent windows (18:00-19:00 and 19:00-20:00) are allowed, not treated as overlapping",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "18:00",
      endTime: "19:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "20:00",
    });

    const windows = await getProfileAvailability(userId);
    assert.equal(windows.length, 2);
  },
);

test(
  "the same time range is allowed on a DIFFERENT day for the same user",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "18:00",
      endTime: "20:00",
    });
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: TUESDAY,
      startTime: "18:00",
      endTime: "20:00",
    });
    const windows = await getProfileAvailability(userId);
    assert.equal(windows.length, 2);
  },
);

test(
  "the same time range is allowed for two DIFFERENT users on the same day",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userA = await makeUser();
    const userB = await makeUser();
    await addProfileAvailabilityWindow(userA, {
      dayOfWeek: MONDAY,
      startTime: "18:00",
      endTime: "20:00",
    });
    await addProfileAvailabilityWindow(userB, {
      dayOfWeek: MONDAY,
      startTime: "18:00",
      endTime: "20:00",
    });

    assert.equal((await getProfileAvailability(userA)).length, 1);
    assert.equal((await getProfileAvailability(userB)).length, 1);
  },
);

test(
  "an update that would create an overlap is rejected, with no partial modification",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();
    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "07:00",
      endTime: "09:00",
    });
    const second = await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    // Try to move the second window so it overlaps the first.
    await assert.rejects(
      () => updateProfileAvailabilityWindow(userId, second.id, { startTime: "08:00" }),
      (err) => {
        assert.equal(err.message, "OVERLAP");
        return true;
      },
    );

    // The second window must be exactly as it was before the failed update —
    // a single UPDATE statement is atomic, so no partial change is possible.
    const windows = await getProfileAvailability(userId);
    const unchanged = windows.find((w) => w.id === second.id);
    assert.equal(unchanged.startTime, "19:00:00");
    assert.equal(unchanged.endTime, "22:00:00");
  },
);

test(
  "existing profile fields, playing areas, gallery, and reliability on the same user are unaffected by availability",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const userId = await makeUser();

    await updateProfileFields(userId, { firstName: "Riya", travelRadiusKm: 10 });
    await addProfilePlayingArea(userId, { name: "Kharadi", latitude: 18.553, longitude: 73.947 });
    await addProfilePhotos(userId, [{ photoUrl: "https://cdn/g1.jpg", publicId: "g1" }]);
    const scoreBefore = await getReliabilityScore(userId);

    await addProfileAvailabilityWindow(userId, {
      dayOfWeek: MONDAY,
      startTime: "19:00",
      endTime: "22:00",
    });

    const profile = await getFullProfile(userId);
    assert.equal(profile.firstName, "Riya");
    assert.equal(profile.travelRadiusKm, 10);
    assert.equal((await getProfilePlayingAreas(userId)).length, 1);
    assert.equal((await getProfilePhotos(userId)).length, 1);
    assert.equal(await getReliabilityScore(userId), scoreBefore);
  },
);

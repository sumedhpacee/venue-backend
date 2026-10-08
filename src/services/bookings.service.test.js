import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// Must run before importing db.js (directly or transitively) — dotenv
// won't override an already-set env var, and ESM import bindings resolve
// before any top-level statement below a static import would run, so this
// has to happen ahead of any static import of a module that touches db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let createBooking;
let STALE_PENDING_GRACE_MINUTES;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ createBooking, STALE_PENDING_GRACE_MINUTES } = await import("./bookings.service.js"));
}

let venueId;
let sportId;
const userId1 = "11111111-1111-1111-1111-111111111111";
const userId2 = "22222222-2222-2222-2222-222222222222";

before(async () => {
  if (!dbReachable) return;

  await sql`DELETE FROM bookings WHERE venue_id IN (SELECT id FROM venues WHERE name = 'Test Arena — bookings.service.test.js')`;
  await sql`DELETE FROM venue_pricing WHERE venue_id IN (SELECT id FROM venues WHERE name = 'Test Arena — bookings.service.test.js')`;
  await sql`DELETE FROM venue_sports WHERE venue_id IN (SELECT id FROM venues WHERE name = 'Test Arena — bookings.service.test.js')`;
  await sql`DELETE FROM venues WHERE name = 'Test Arena — bookings.service.test.js'`;
  await sql`DELETE FROM users WHERE id IN (${userId1}, ${userId2})`;

  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userId1}, 'test-uid-1', 'test1@bookings.test')`;
  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${userId2}, 'test-uid-2', 'test2@bookings.test')`;

  const sportRows = await sql`SELECT id FROM sports WHERE name = 'Football' LIMIT 1`;
  sportId = sportRows[0].id;

  const venueRows = await sql`
    INSERT INTO venues (name, address, location, city, open_time, close_time)
    VALUES ('Test Arena — bookings.service.test.js', '1 Test St', POINT(12.9, 77.6), 'TestCity', '06:00', '23:00')
    RETURNING id
  `;
  venueId = venueRows[0].id;

  await sql`INSERT INTO venue_sports (venue_id, sport_id) VALUES (${venueId}, ${sportId})`;
  await sql`
    INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
    VALUES (${venueId}, '00:00', '23:59', 500)
  `;
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM bookings WHERE venue_id = ${venueId}`;
  await sql`DELETE FROM venue_pricing WHERE venue_id = ${venueId}`;
  await sql`DELETE FROM venue_sports WHERE venue_id = ${venueId}`;
  await sql`DELETE FROM venues WHERE id = ${venueId}`;
  await sql`DELETE FROM users WHERE id IN (${userId1}, ${userId2})`;
  if (sql.end) await sql.end();
});

test(
  "createBooking succeeds for a fresh, unclaimed slot",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    const result = await createBooking({
      userId: userId1,
      venueId,
      sportId,
      bookingDate: "2027-01-10",
      startTime: "10:00",
      endTime: "11:00",
    });

    assert.ok(result.id);
    assert.equal(result.status, "Booking Confirmed Successfully");
  },
);

test(
  "a duplicate booking attempt for the same active slot is rejected by the real DB constraint",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await createBooking({
      userId: userId1,
      venueId,
      sportId,
      bookingDate: "2027-01-11",
      startTime: "10:00",
      endTime: "11:00",
    });

    await assert.rejects(() =>
      createBooking({
        userId: userId2,
        venueId,
        sportId,
        bookingDate: "2027-01-11",
        startTime: "10:00",
        endTime: "11:00",
      }),
    );
  },
);

test(
  "a fresh (non-expired) pending booking still blocks the slot for another user",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // Real pending booking, created just now — well within the grace window.
    await sql`
      INSERT INTO bookings (user_id, venue_id, sport_id, booking_date, start_time, end_time, price, payment_status)
      VALUES (${userId1}, ${venueId}, ${sportId}, '2027-01-12', '10:00', '11:00', 500, 'pending')
    `;

    await assert.rejects(() =>
      createBooking({
        userId: userId2,
        venueId,
        sportId,
        bookingDate: "2027-01-12",
        startTime: "10:00",
        endTime: "11:00",
      }),
    );
  },
);

test(
  "a pending booking past the stale-pending grace period is released, freeing the slot",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    assert.equal(
      STALE_PENDING_GRACE_MINUTES,
      30,
      "this test assumes the real, current grace period — update if that constant changes",
    );

    // Real pending booking, backdated past the real grace period — the same
    // condition createBooking's lazy-expiry UPDATE checks for.
    await sql`
      INSERT INTO bookings (user_id, venue_id, sport_id, booking_date, start_time, end_time, price, payment_status, created_at)
      VALUES (
        ${userId1}, ${venueId}, ${sportId}, '2027-01-13', '10:00', '11:00', 500, 'pending',
        NOW() - ((${STALE_PENDING_GRACE_MINUTES} + 5) * INTERVAL '1 minute')
      )
    `;

    const result = await createBooking({
      userId: userId2,
      venueId,
      sportId,
      bookingDate: "2027-01-13",
      startTime: "10:00",
      endTime: "11:00",
    });

    assert.ok(result.id);
    assert.equal(result.status, "Booking Confirmed Successfully");

    // The stale booking should now read as cancelled, not silently vanished.
    const staleRows = await sql`
      SELECT status FROM bookings
      WHERE venue_id = ${venueId} AND booking_date = '2027-01-13' AND start_time = '10:00'
        AND user_id = ${userId1}
    `;
    assert.equal(staleRows[0].status, "cancelled");
  },
);

test(
  "a paid booking's slot is never released, even long after the grace period",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    await sql`
      INSERT INTO bookings (user_id, venue_id, sport_id, booking_date, start_time, end_time, price, payment_status, created_at)
      VALUES (
        ${userId1}, ${venueId}, ${sportId}, '2027-01-14', '10:00', '11:00', 500, 'paid',
        NOW() - ((${STALE_PENDING_GRACE_MINUTES} + 5) * INTERVAL '1 minute')
      )
    `;

    await assert.rejects(() =>
      createBooking({
        userId: userId2,
        venueId,
        sportId,
        bookingDate: "2027-01-14",
        startTime: "10:00",
        endTime: "11:00",
      }),
    );
  },
);

test(
  "two concurrent booking attempts for the exact same slot: exactly one succeeds, the other fails cleanly, no duplicate active booking",
  { skip: !dbReachable && "test DB not reachable — run `npm run test:db:up` first" },
  async () => {
    // Both requests race for the same never-before-touched slot — this
    // exercises the real partial unique index (uq_venue_sport_slot_active)
    // under genuine concurrency, not just a sequential check-then-act.
    const attempt = (userId) =>
      createBooking({
        userId,
        venueId,
        sportId,
        bookingDate: "2027-01-15",
        startTime: "10:00",
        endTime: "11:00",
      });

    const results = await Promise.allSettled([attempt(userId1), attempt(userId2)]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    assert.equal(fulfilled.length, 1, "exactly one booking attempt must succeed");
    assert.equal(rejected.length, 1, "exactly one booking attempt must fail");
    // The loser must fail with a real error, not hang or throw something
    // unexpected/uncaught — assert.allSettled already proves no uncaught
    // exception escaped the service call itself.
    assert.ok(rejected[0].reason instanceof Error);

    const activeRows = await sql`
      SELECT id, user_id FROM bookings
      WHERE venue_id = ${venueId}
        AND booking_date = '2027-01-15'
        AND start_time = '10:00'
        AND status != 'cancelled'
    `;
    assert.equal(
      activeRows.length,
      1,
      "the DB must end up with exactly one active booking for the slot, no partial/duplicate state",
    );
  },
);

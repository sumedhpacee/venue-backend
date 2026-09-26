import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js / venues.service.test.js for the rationale on this ordering.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let getVenues, getAmenities, getCities, getVenue, getVenueSlots;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ getVenues, getAmenities, getCities, getVenue, getVenueSlots } =
    await import("./venues.controller.js"));
}

const NAME_PREFIX = "Test Venue — venues.controller.test.js";
let venueId, sportId;

before(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM venues WHERE name LIKE ${NAME_PREFIX + "%"}`;

  const [sport] = await sql`SELECT id FROM sports WHERE name = 'Badminton' LIMIT 1`;
  sportId = sport.id;

  const [venue] = await sql`
    INSERT INTO venues (name, address, location, city, open_time, close_time)
    VALUES (${NAME_PREFIX + " Arena"}, 'addr', POINT(72.8777, 19.0760), 'Mumbai', '06:00', '23:00')
    RETURNING id
  `;
  venueId = venue.id;
  await sql`INSERT INTO venue_sports (venue_id, sport_id) VALUES (${venueId}, ${sportId})`;
  await sql`INSERT INTO venue_pricing (venue_id, start_time, end_time, price) VALUES (${venueId}, '00:00', '23:59', 500)`;
});

after(async () => {
  if (!dbReachable) return;
  await sql`DELETE FROM venue_pricing WHERE venue_id = ${venueId}`;
  await sql`DELETE FROM venue_sports WHERE venue_id = ${venueId}`;
  await sql`DELETE FROM venues WHERE id = ${venueId}`;
  if (sql.end) await sql.end();
});

const skip = () => !dbReachable && "test DB not reachable — run `npm run test:db:up` first";

// A minimal req/res double — no supertest/express harness needed, since the controller
// functions are plain (req, res) => {} handlers with no other Express-specific dependency.
// Matches this repo's existing convention of no controller-level test infrastructure
// beyond direct function calls (see PACEE-backend's other *.test.js files).
function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

// ── minRating validation (the confirmed bug, now fixed with a proper 400) ────
test("minRating=abc returns 400, not a silent empty result", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { minRating: "abc" } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /minRating/i);
});

test("minRating=4.5 (valid) returns 200 with results", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { minRating: "4.5" } }, res);
  assert.equal(res.statusCode, 200);
  assert.ok(Array.isArray(res.body.venues));
});

test("minRating omitted entirely returns 200 (no filter)", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: {} }, res);
  assert.equal(res.statusCode, 200);
});

// ── lat/lng validation (unchanged, existing behavior) ─────────────────────────
test("lat without lng is silently ignored, not a 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { lat: "19.0760" } }, res);
  assert.equal(res.statusCode, 200);
});

test("lat and lng both present but non-numeric returns 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { lat: "abc", lng: "def" } }, res);
  assert.equal(res.statusCode, 400);
});

// ── venueType validation ───────────────────────────────────────────────────────
test("venueType=treehouse (invalid enum value) returns 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { venueType: "treehouse" } }, res);
  assert.equal(res.statusCode, 400);
});

test("venueType=indoor (valid) returns 200", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { venueType: "indoor" } }, res);
  assert.equal(res.statusCode, 200);
});

// ── availability validation ────────────────────────────────────────────────────
test("availableFrom without availableDate returns 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { availableFrom: "10:00" } }, res);
  assert.equal(res.statusCode, 400);
});

test("malformed availableDate returns 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { availableDate: "15-03-2027" } }, res);
  assert.equal(res.statusCode, 400);
});

test("malformed availableFrom time returns 400", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { availableDate: "2027-03-15", availableFrom: "10am" } }, res);
  assert.equal(res.statusCode, 400);
});

test("valid availableDate alone (no from/to) returns 200", { skip: skip() }, async () => {
  const res = mockRes();
  await getVenues({ query: { availableDate: "2027-03-15" } }, res);
  assert.equal(res.statusCode, 200);
});

// ── amenities / cities endpoints ───────────────────────────────────────────────
test("GET /venues/amenities returns the canonical list", { skip: skip() }, async () => {
  const res = mockRes();
  await getAmenities({}, res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.amenities.some((a) => a.key === "parking"));
});

test("GET /venues/cities returns distinct city names", { skip: skip() }, async () => {
  const res = mockRes();
  await getCities({}, res);
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.cities.includes("Mumbai"));
});

// ── security, at the controller layer too (defense in depth on top of the
// service-level tests in venues.service.test.js) ──────────────────────────────
test(
  "SQL injection through the controller's query params does not error or leak data",
  { skip: skip() },
  async () => {
    const res = mockRes();
    await getVenues({ query: { city: "Mumbai'; DROP TABLE venues; --" } }, res);
    assert.equal(res.statusCode, 200);
    const stillThere = await sql`SELECT COUNT(*)::int AS n FROM venues`;
    assert.ok(stillThere[0].n > 0);
  },
);

// ── regression: existing single-venue and slots endpoints are unaffected ──────
test(
  "regression: GET /venues/:id still works after the filter changes",
  { skip: skip() },
  async () => {
    const res = mockRes();
    await getVenue({ params: { id: String(venueId) } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.name, NAME_PREFIX + " Arena");
  },
);

// getVenueById now also returns venue_type/amenities (Phase P14) — this fixture venue has
// no amenities row and relies on the migration's venue_type DEFAULT 'both', so it doubles
// as the "amenities empty" / "venueType present" case at the controller (response
// passthrough) layer — deeper aggregation/multi-amenity/no-duplicate cases are covered at
// the service level in venues.service.test.js.
test(
  "GET /venues/:id response includes venueType and an empty amenities array",
  { skip: skip() },
  async () => {
    const res = mockRes();
    await getVenue({ params: { id: String(venueId) } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.venueType, "both");
    assert.deepEqual(res.body.amenities, []);
  },
);

test(
  "regression: GET /venues/:id/slots still works after the filter changes",
  { skip: skip() },
  async () => {
    const res = mockRes();
    await getVenueSlots(
      { params: { id: String(venueId) }, query: { sport_id: String(sportId), date: "2027-03-15" } },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(res.body.slots));
  },
);

test(
  "regression: GET /venues/:id for a nonexistent id still returns 404",
  { skip: skip() },
  async () => {
    const res = mockRes();
    await getVenue({ params: { id: "999999999" } }, res);
    assert.equal(res.statusCode, 404);
  },
);

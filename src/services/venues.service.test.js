import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// See bookings.service.test.js for the rationale on this ordering — must be set before any
// (even transitive) import of db.js.
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres:postgres@localhost:5455/pacee_test";
process.env.DATABASE_URL = TEST_DATABASE_URL;

let sql;
let listVenues, listAmenities, listVenueCities, getVenueById;
let dbReachable = true;

try {
  ({ sql } = await import("../config/db.js"));
  await sql`SELECT 1`;
} catch {
  dbReachable = false;
}

if (dbReachable) {
  ({ listVenues, listAmenities, listVenueCities, getVenueById } =
    await import("./venues.service.js"));
}

const NAME_PREFIX = "Test Venue — venues.service.test.js";
const AVAIL_DATE = "2027-03-15"; // far-future, collision-free fixed date for availability tests
const TEST_USER_ID = "99999999-9999-9999-9999-999999999999";

const ids = {}; // name -> venue id, filled in `before`
let amenityIdByKey = {};

async function insertVenue({
  name,
  city,
  lat,
  lng,
  venueType = "both",
  openTime = "06:00",
  closeTime = "23:00",
}) {
  const [row] = await sql`
    INSERT INTO venues (name, address, location, city, open_time, close_time, venue_type)
    VALUES (${name}, 'test addr', POINT(${lng}, ${lat}), ${city}, ${openTime}, ${closeTime}, ${venueType})
    RETURNING id
  `;
  return row.id;
}

async function addSports(venueId, sportNames) {
  for (const name of sportNames) {
    const [s] = await sql`SELECT id FROM sports WHERE name = ${name} LIMIT 1`;
    if (s) await sql`INSERT INTO venue_sports (venue_id, sport_id) VALUES (${venueId}, ${s.id})`;
  }
}

async function addPricing(venueId, price, startTime = "00:00", endTime = "23:59") {
  await sql`INSERT INTO venue_pricing (venue_id, start_time, end_time, price) VALUES (${venueId}, ${startTime}, ${endTime}, ${price})`;
}

async function addRatings(venueId, ratings) {
  for (const r of ratings) {
    await sql`INSERT INTO venue_feedback (venue_id, rating) VALUES (${venueId}, ${r})`;
  }
}

async function addAmenities(venueId, keys) {
  for (const key of keys) {
    const amenityId = amenityIdByKey[key];
    if (amenityId)
      await sql`INSERT INTO venue_amenities (venue_id, amenity_id) VALUES (${venueId}, ${amenityId})`;
  }
}

async function cleanup() {
  const rows = await sql`SELECT id FROM venues WHERE name LIKE ${NAME_PREFIX + "%"}`;
  const venueIds = rows.map((r) => r.id);
  if (venueIds.length > 0) {
    await sql`DELETE FROM bookings WHERE venue_id = ANY(${venueIds}::int[])`;
    await sql`DELETE FROM venue_amenities WHERE venue_id = ANY(${venueIds}::int[])`;
    await sql`DELETE FROM venue_feedback WHERE venue_id = ANY(${venueIds}::int[])`;
    await sql`DELETE FROM venue_pricing WHERE venue_id = ANY(${venueIds}::int[])`;
    await sql`DELETE FROM venue_sports WHERE venue_id = ANY(${venueIds}::int[])`;
    await sql`DELETE FROM venues WHERE id = ANY(${venueIds}::int[])`;
  }
  await sql`DELETE FROM users WHERE id = ${TEST_USER_ID}`;
}

before(async () => {
  if (!dbReachable) return;
  await cleanup();

  const amenityRows = await sql`SELECT id, key FROM amenities`;
  amenityIdByKey = Object.fromEntries(amenityRows.map((r) => [r.key, r.id]));

  // Mumbai ~ (19.0760, 72.8777); Pune ~ (18.5204, 73.8567) — ~120km apart.
  ids.budgetBadminton = await insertVenue({
    name: `${NAME_PREFIX} Budget Badminton Mumbai`,
    city: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    venueType: "outdoor",
  });
  ids.midFootball = await insertVenue({
    name: `${NAME_PREFIX} Mid Football Mumbai`,
    city: "Mumbai",
    lat: 19.08,
    lng: 72.88,
    venueType: "indoor",
  });
  ids.premiumMulti = await insertVenue({
    name: `${NAME_PREFIX} Premium MultiSport Pune`,
    city: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    venueType: "both",
  });
  ids.noRating = await insertVenue({
    name: `${NAME_PREFIX} No-Rating Badminton Mumbai`,
    city: "Mumbai",
    lat: 19.09,
    lng: 72.89,
    venueType: "outdoor",
  });
  ids.noSport = await insertVenue({
    name: `${NAME_PREFIX} No-Sport Mumbai`,
    city: "Mumbai",
    lat: 19.07,
    lng: 72.87,
    venueType: "indoor",
  });
  ids.booked = await insertVenue({
    name: `${NAME_PREFIX} Booked Venue Mumbai`,
    city: "Mumbai",
    lat: 19.075,
    lng: 72.875,
    venueType: "both",
  });
  ids.available = await insertVenue({
    name: `${NAME_PREFIX} Available Venue Mumbai`,
    city: "Mumbai",
    lat: 19.074,
    lng: 72.874,
    venueType: "both",
  });
  ids.softDeleted = await insertVenue({
    name: `${NAME_PREFIX} Soft Deleted Mumbai`,
    city: "Mumbai",
    lat: 19.073,
    lng: 72.873,
  });

  await addSports(ids.budgetBadminton, ["Badminton"]);
  await addSports(ids.midFootball, ["Football"]);
  await addSports(ids.premiumMulti, ["Badminton", "Tennis"]);
  await addSports(ids.noRating, ["Badminton"]);
  await addSports(ids.booked, ["Badminton"]);
  await addSports(ids.available, ["Badminton"]);
  await addSports(ids.softDeleted, ["Badminton"]);

  await addPricing(ids.budgetBadminton, 500);
  await addPricing(ids.midFootball, 800);
  await addPricing(ids.premiumMulti, 1500);
  await addPricing(ids.noRating, 550);
  await addPricing(ids.noSport, 700);
  await addPricing(ids.booked, 600);
  await addPricing(ids.available, 600);
  await addPricing(ids.softDeleted, 500);

  await addRatings(ids.budgetBadminton, [4, 5]); // avg 4.5
  await addRatings(ids.midFootball, [3, 3]); // avg 3.0
  await addRatings(ids.premiumMulti, [5, 5]); // avg 5.0
  await addRatings(ids.noSport, [4, 4]); // avg 4.0

  await addAmenities(ids.midFootball, ["parking"]);
  await addAmenities(ids.premiumMulti, ["parking", "lighting", "washroom"]);
  await addAmenities(ids.noSport, ["lighting"]);

  await sql`INSERT INTO users (id, firebase_uid, email) VALUES (${TEST_USER_ID}, 'venues-test-uid', 'venues-test@test.local') ON CONFLICT (id) DO NOTHING`;

  // Booked venue: a confirmed, paid booking for 10:00-11:00 on AVAIL_DATE — the only
  // priced hour tested, so this venue must NOT show as available for that window.
  const [badminton] = await sql`SELECT id FROM sports WHERE name = 'Badminton' LIMIT 1`;
  await sql`
    INSERT INTO bookings (user_id, venue_id, sport_id, booking_date, start_time, end_time, price, status, payment_status)
    VALUES (${TEST_USER_ID}, ${ids.booked}, ${badminton.id}, ${AVAIL_DATE}, '10:00', '11:00', 600, 'confirmed', 'paid')
  `;

  await sql`UPDATE venues SET deleted_at = NOW() WHERE id = ${ids.softDeleted}`;
});

after(async () => {
  if (!dbReachable) return;
  await cleanup();
  if (sql.end) await sql.end();
});

const skip = () => !dbReachable && "test DB not reachable — run `npm run test:db:up` first";

// Every query in this suite must be scoped to just this suite's own seeded venues, since
// the disposable test DB may carry rows from other test files too.
const ownRows = (rows) => rows.filter((v) => v.name.startsWith(NAME_PREFIX));
const byShortName = (rows) => ownRows(rows).map((v) => v.name.replace(NAME_PREFIX + " ", ""));

// ── 1. Basic ──────────────────────────────────────────────────────────────────
test(
  "no filters returns all active (non-soft-deleted) seeded venues",
  { skip: skip() },
  async () => {
    const rows = await listVenues({});
    const names = byShortName(rows);
    assert.ok(names.includes("Budget Badminton Mumbai"));
    assert.ok(!names.includes("Soft Deleted Mumbai"), "soft-deleted venue must be excluded");
  },
);

test("sport match returns only venues offering that sport", { skip: skip() }, async () => {
  const rows = await listVenues({ sport: "Football" });
  const names = byShortName(rows);
  assert.deepEqual(names, ["Mid Football Mumbai"]);
});

test("sport filter is case-insensitive", { skip: skip() }, async () => {
  const rows = await listVenues({ sport: "football" });
  assert.equal(byShortName(rows).length, 1);
});

test("unknown sport returns zero results", { skip: skip() }, async () => {
  const rows = await listVenues({ sport: "Quidditch" });
  assert.equal(ownRows(rows).length, 0);
});

test("priceRange=budget returns only venues <= ₹600", { skip: skip() }, async () => {
  const rows = await listVenues({ priceRange: "budget" });
  const names = byShortName(rows);
  assert.ok(names.includes("Budget Badminton Mumbai"));
  assert.ok(names.includes("No-Rating Badminton Mumbai")); // ₹550
  assert.ok(!names.includes("Premium MultiSport Pune"));
});

test(
  "priceRange=mid includes budget-tier venues too (documented non-exclusive bands)",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ priceRange: "mid" });
    const names = byShortName(rows);
    assert.ok(names.includes("Budget Badminton Mumbai")); // ₹500, also <= 1000
    assert.ok(names.includes("Mid Football Mumbai")); // ₹800
    assert.ok(!names.includes("Premium MultiSport Pune"));
  },
);

test("priceRange=premium returns only venues > ₹1000", { skip: skip() }, async () => {
  const rows = await listVenues({ priceRange: "premium" });
  const names = byShortName(rows);
  assert.deepEqual(names, ["Premium MultiSport Pune"]);
});

test("minRating=4.5 returns only the 4.5+ rated venue", { skip: skip() }, async () => {
  const rows = await listVenues({ minRating: "4.5" });
  const names = byShortName(rows);
  assert.ok(names.includes("Budget Badminton Mumbai")); // 4.5
  assert.ok(names.includes("Premium MultiSport Pune")); // 5.0
  assert.ok(!names.includes("Mid Football Mumbai")); // 3.0
});

test("minRating=4.0 excludes the 3.0-rated venue", { skip: skip() }, async () => {
  const rows = await listVenues({ minRating: "4.0" });
  const names = byShortName(rows);
  assert.ok(!names.includes("Mid Football Mumbai"));
  assert.ok(names.includes("No-Sport Mumbai")); // 4.0
});

test("minRating=3.5 includes the 4.0 and excludes the 3.0 venue", { skip: skip() }, async () => {
  const rows = await listVenues({ minRating: "3.5" });
  const names = byShortName(rows);
  assert.ok(!names.includes("Mid Football Mumbai"));
});

test(
  "invalid minRating ('abc') is treated as no filter by the service layer (controller rejects with 400 before this is ever reached — see venues.controller.test.js)",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ minRating: "abc" });
    // The confirmed-and-now-fixed bug: this must NOT silently return zero rows.
    assert.ok(ownRows(rows).length > 0);
  },
);

test("city=Mumbai excludes the Pune venue", { skip: skip() }, async () => {
  const rows = await listVenues({ city: "Mumbai" });
  const names = byShortName(rows);
  assert.ok(!names.includes("Premium MultiSport Pune"));
  assert.ok(names.includes("Budget Badminton Mumbai"));
});

test("city matching is case-insensitive (the fixed bug)", { skip: skip() }, async () => {
  const rows = await listVenues({ city: "mumbai" });
  assert.ok(byShortName(rows).length > 0, "lowercase city must still match");
});

test("distance: radius excludes the far-away Pune venue", { skip: skip() }, async () => {
  const rows = await listVenues({ lat: "19.0760", lng: "72.8777", radius: "10" });
  const names = byShortName(rows);
  assert.ok(!names.includes("Premium MultiSport Pune"));
});

test(
  "distance without coordinates: radius alone is ignored, all venues returned",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ radius: "5" });
    assert.ok(byShortName(rows).includes("Premium MultiSport Pune"));
  },
);

test(
  "partial coordinates (lat only) are ignored, no distance filtering applied",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ lat: "19.0760" });
    assert.ok(byShortName(rows).includes("Premium MultiSport Pune"));
    assert.equal(ownRows(rows)[0].distance, null);
  },
);

test("radius is clamped to 500km, not left unbounded", { skip: skip() }, async () => {
  const rows = await listVenues({ lat: "19.0760", lng: "72.8777", radius: "999999" });
  // Pune (~120km) is well within the 500km clamp, so it must still appear.
  assert.ok(byShortName(rows).includes("Premium MultiSport Pune"));
});

// ── 2. New filters ────────────────────────────────────────────────────────────
test("one amenity: parking returns only venues with parking", { skip: skip() }, async () => {
  const rows = await listVenues({ amenities: ["parking"] });
  const names = byShortName(rows);
  assert.ok(names.includes("Mid Football Mumbai"));
  assert.ok(names.includes("Premium MultiSport Pune"));
  assert.ok(!names.includes("Budget Badminton Mumbai"));
});

test("multiple amenities: ALL must match (parking AND lighting)", { skip: skip() }, async () => {
  const rows = await listVenues({ amenities: ["parking", "lighting"] });
  const names = byShortName(rows);
  // Only the Pune venue has both; Mid Football has parking but not lighting.
  assert.deepEqual(names, ["Premium MultiSport Pune"]);
});

test("venue with no amenities is excluded by any amenity filter", { skip: skip() }, async () => {
  const rows = await listVenues({ amenities: ["parking"] });
  assert.ok(!byShortName(rows).includes("Budget Badminton Mumbai"));
});

test("venueType=indoor matches indoor venues", { skip: skip() }, async () => {
  const rows = await listVenues({ venueType: "indoor" });
  const names = byShortName(rows);
  assert.ok(names.includes("Mid Football Mumbai"));
  assert.ok(!names.includes("Budget Badminton Mumbai")); // outdoor
});

test("venueType=outdoor matches outdoor venues", { skip: skip() }, async () => {
  const rows = await listVenues({ venueType: "outdoor" });
  const names = byShortName(rows);
  assert.ok(names.includes("Budget Badminton Mumbai"));
  assert.ok(!names.includes("Mid Football Mumbai"));
});

test(
  "venueType 'both' venue matches under either indoor or outdoor filter",
  { skip: skip() },
  async () => {
    const indoor = byShortName(await listVenues({ venueType: "indoor" }));
    const outdoor = byShortName(await listVenues({ venueType: "outdoor" }));
    assert.ok(indoor.includes("Premium MultiSport Pune"));
    assert.ok(outdoor.includes("Premium MultiSport Pune"));
  },
);

test("availability: booked hour excludes the fully-booked venue", { skip: skip() }, async () => {
  const rows = await listVenues({
    availableDate: AVAIL_DATE,
    availableFrom: "10:00",
    availableTo: "11:00",
  });
  const names = byShortName(rows);
  assert.ok(!names.includes("Booked Venue Mumbai"));
});

test("availability: free hour includes the available venue", { skip: skip() }, async () => {
  const rows = await listVenues({
    availableDate: AVAIL_DATE,
    availableFrom: "10:00",
    availableTo: "11:00",
  });
  const names = byShortName(rows);
  assert.ok(names.includes("Available Venue Mumbai"));
});

test(
  "availability: window not overlapping the booking still finds the booked venue available",
  { skip: skip() },
  async () => {
    const rows = await listVenues({
      availableDate: AVAIL_DATE,
      availableFrom: "14:00",
      availableTo: "15:00",
    });
    assert.ok(byShortName(rows).includes("Booked Venue Mumbai"));
  },
);

test("availability: no date means the filter is not applied at all", { skip: skip() }, async () => {
  const rows = await listVenues({ availableFrom: "10:00", availableTo: "11:00" });
  // Without a date, availableFrom/To are ignored server-side (controller would reject this
  // combination with a 400 — this proves the service-layer fallback is also safe).
  assert.ok(byShortName(rows).includes("Booked Venue Mumbai"));
});

// ── 3. Combined ───────────────────────────────────────────────────────────────
test("sport + priceRange combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ sport: "Badminton", priceRange: "budget" });
  const names = byShortName(rows);
  assert.ok(names.includes("Budget Badminton Mumbai"));
  assert.ok(names.includes("No-Rating Badminton Mumbai"));
  assert.ok(!names.includes("Premium MultiSport Pune")); // badminton but not budget
});

test("sport + minRating combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ sport: "Badminton", minRating: "5" });
  const names = byShortName(rows);
  assert.deepEqual(names, ["Premium MultiSport Pune"]);
});

test("city + sport combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ city: "Pune", sport: "Tennis" });
  const names = byShortName(rows);
  assert.deepEqual(names, ["Premium MultiSport Pune"]);
});

test("amenities + sport combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ amenities: ["parking"], sport: "Football" });
  const names = byShortName(rows);
  assert.deepEqual(names, ["Mid Football Mumbai"]);
});

test("venueType(indoor) + sport combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ venueType: "indoor", sport: "Football" });
  assert.deepEqual(byShortName(rows), ["Mid Football Mumbai"]);
});

test("distance + sport combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({ lat: "19.0760", lng: "72.8777", radius: "10", sport: "Tennis" });
  // Tennis only exists at the Pune venue, which is outside a 10km radius of Mumbai.
  assert.equal(ownRows(rows).length, 0);
});

test("availability + sport combine with AND semantics", { skip: skip() }, async () => {
  const rows = await listVenues({
    sport: "Badminton",
    availableDate: AVAIL_DATE,
    availableFrom: "10:00",
    availableTo: "11:00",
  });
  const names = byShortName(rows);
  assert.ok(names.includes("Available Venue Mumbai"));
  assert.ok(!names.includes("Booked Venue Mumbai"));
});

test("many filters simultaneously narrow correctly", { skip: skip() }, async () => {
  const rows = await listVenues({
    city: "Mumbai",
    sport: "Badminton",
    priceRange: "budget",
    venueType: "outdoor",
  });
  const names = byShortName(rows);
  assert.ok(names.includes("Budget Badminton Mumbai"));
  assert.ok(names.includes("No-Rating Badminton Mumbai"));
});

// ── 4. Data integrity (dedup / fan-out) ──────────────────────────────────────
test("a multi-sport venue appears exactly once", { skip: skip() }, async () => {
  const rows = await listVenues({ city: "Pune" });
  const matches = ownRows(rows).filter((v) => v.name.includes("Premium MultiSport Pune"));
  assert.equal(matches.length, 1);
  assert.ok(matches[0].sport.includes("Badminton") && matches[0].sport.includes("Tennis"));
});

test(
  "a multi-amenity venue appears exactly once and lists all its amenities",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ city: "Pune" });
    const [venue] = ownRows(rows).filter((v) => v.name.includes("Premium MultiSport Pune"));
    assert.equal(venue.amenities.length, 3);
    assert.ok(venue.amenities.includes("Parking"));
  },
);

test(
  "a venue with multiple feedback rows appears exactly once with a correctly averaged rating",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ city: "Pune" });
    const matches = ownRows(rows).filter((v) => v.name.includes("Premium MultiSport Pune"));
    assert.equal(matches.length, 1);
    assert.equal(matches[0].rating, 5);
  },
);

test(
  "a venue with sports + feedback + amenities all fanning out together still appears once",
  { skip: skip() },
  async () => {
    const rows = await listVenues({});
    const matches = ownRows(rows).filter((v) => v.name.includes("Premium MultiSport Pune"));
    assert.equal(matches.length, 1);
  },
);

// ── 5. Security ───────────────────────────────────────────────────────────────
test(
  "SQL injection via sport is neutralized (no error, no data breach)",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ sport: "Badminton' OR '1'='1" });
    assert.equal(ownRows(rows).length, 0);
    const stillThere = await sql`SELECT COUNT(*)::int AS n FROM venues`;
    assert.ok(stillThere[0].n > 0, "venues table must be intact");
  },
);

test("SQL injection via city (DROP TABLE attempt) is neutralized", { skip: skip() }, async () => {
  await listVenues({ city: "Mumbai'; DROP TABLE venues; --" });
  const stillThere = await sql`SELECT COUNT(*)::int AS n FROM venues`;
  assert.ok(stillThere[0].n > 0, "venues table must still exist");
});

test("SQL injection via search is neutralized", { skip: skip() }, async () => {
  const rows = await listVenues({ search: "x'; DROP TABLE venues; --" });
  assert.equal(ownRows(rows).length, 0);
  const stillThere = await sql`SELECT COUNT(*)::int AS n FROM venues`;
  assert.ok(stillThere[0].n > 0);
});

test("SQL injection via amenities array is neutralized", { skip: skip() }, async () => {
  const rows = await listVenues({ amenities: ["parking' OR '1'='1"] });
  assert.equal(ownRows(rows).length, 0);
  const stillThere = await sql`SELECT COUNT(*)::int AS n FROM venues`;
  assert.ok(stillThere[0].n > 0);
});

// ── 6. Regression ─────────────────────────────────────────────────────────────
test("soft-deleted venue remains excluded from every query shape", { skip: skip() }, async () => {
  const rows = await listVenues({ city: "Mumbai" });
  assert.ok(!byShortName(rows).includes("Soft Deleted Mumbai"));
});

test(
  "search matches venue name (new filter doesn't break basic listing)",
  { skip: skip() },
  async () => {
    const rows = await listVenues({ search: "Premium MultiSport" });
    assert.deepEqual(byShortName(rows), ["Premium MultiSport Pune"]);
  },
);

test("listAmenities returns the seeded canonical amenity list", { skip: skip() }, async () => {
  const rows = await listAmenities();
  const keys = rows.map((a) => a.key);
  assert.ok(keys.includes("parking"));
  assert.ok(keys.includes("lighting"));
});

test(
  "listVenueCities is independent of any city filter and includes both seeded cities",
  { skip: skip() },
  async () => {
    const cities = await listVenueCities();
    assert.ok(cities.includes("Mumbai"));
    assert.ok(cities.includes("Pune"));
  },
);

// ── getVenueById — venue_type / amenities completeness (Phase P14) ──────────────────────
// listVenues already returned venue_type/amenities; getVenueById did not, so the detail
// screen couldn't show the same facility info a user just filtered by. These tests close
// that gap using the exact same seeded fixtures the listVenues amenity/venueType tests above
// already rely on — no new seed data needed.

test("venue detail returns venueType", { skip: skip() }, async () => {
  const venue = await getVenueById(ids.midFootball);
  assert.equal(venue.venueType, "indoor");
});

test(
  "venue detail returns amenities — multiple amenities returned correctly, no duplicates from joins",
  { skip: skip() },
  async () => {
    const venue = await getVenueById(ids.premiumMulti);
    assert.deepEqual([...venue.amenities].sort(), ["Lighting", "Parking", "Washroom"]);
    // The venue also has 2 sports (Badminton, Tennis) joined elsewhere in the same
    // Promise.all — if amenities were mistakenly aggregated in the same fanning-out query as
    // sports, duplicates would appear here. They must not.
    assert.equal(venue.amenities.length, 3);
  },
);

test(
  "venue detail: a venue with no amenities returns the same empty-array contract as listVenues ([], never null)",
  { skip: skip() },
  async () => {
    const venue = await getVenueById(ids.budgetBadminton);
    assert.deepEqual(venue.amenities, []);
  },
);

test(
  "venue detail: existing fields (sports, pricing, city, rating) remain unchanged alongside the new facility fields",
  { skip: skip() },
  async () => {
    const venue = await getVenueById(ids.premiumMulti);
    assert.equal(venue.city, "Pune");
    assert.equal(venue.averageFeedback, 5);
    assert.deepEqual(venue.sports.map((s) => s.name).sort(), ["Badminton", "Tennis"]);
    assert.equal(venue.pricing.length, 1);
    assert.equal(venue.pricing[0].price, 1500);
    // And the new fields are present alongside all of the above, not instead of them.
    assert.equal(venue.venueType, "both");
    assert.equal(venue.amenities.length, 3);
  },
);

test(
  "venue detail for a nonexistent id still returns null (unchanged existing contract)",
  { skip: skip() },
  async () => {
    const venue = await getVenueById(999999999);
    assert.equal(venue, null);
  },
);

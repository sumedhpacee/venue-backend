import { sql } from "../config/db.js";
import { STALE_PENDING_GRACE_MINUTES } from "./bookings.service.js";

// Business timezone for "today"/"now" comparisons (venue open hours, bookings).
const BUSINESS_TZ = "Asia/Kolkata";

/**
 * @param {object} filters
 * @param {string} [filters.city]
 * @param {string} [filters.sport]
 * @param {string} [filters.priceRange] - "budget" | "mid" | "premium"
 * @param {number|string} [filters.minRating] - already validated to a finite number by the
 *   controller; a raw string is still accepted (and safely re-validated here) for callers
 *   that go directly through the service, e.g. tests.
 * @param {string[]} [filters.amenities] - amenity keys; venue must have ALL of them
 * @param {string} [filters.venueType] - "indoor" | "outdoor" | "both"
 * @param {string} [filters.availableDate] - "YYYY-MM-DD"
 * @param {string} [filters.availableFrom] - "HH:MM", defaults to start of day
 * @param {string} [filters.availableTo] - "HH:MM", defaults to end of day
 * @param {string} [filters.search] - matched against name/address/city
 */
export const listVenues = async (filters = {}) => {
  const { city, sport, priceRange, search } = filters;
  const trimmedCity = typeof city === "string" && city.trim() ? city.trim() : null;
  const trimmedSport = typeof sport === "string" && sport.trim() ? sport.trim() : null;
  const trimmedSearch = typeof search === "string" && search.trim() ? search.trim() : null;

  let maxPrice = null;
  let minPrice = null;
  if (priceRange === "budget") maxPrice = 600;
  else if (priceRange === "mid") maxPrice = 1000;
  else if (priceRange === "premium") minPrice = 1000;

  // Defensive re-validation independent of the controller's own check (see
  // venues.controller.js) — a direct caller (tests, another future route) must not be able
  // to smuggle a non-finite value into `>= NaN`, which Postgres treats as "greater than
  // everything" (i.e. never true), silently returning zero rows instead of erroring or
  // behaving as "no filter". Invalid input here is treated as "no filter" rather than
  // thrown, since the controller is the layer responsible for rejecting the request with a
  // 400 — this is a safety net, not the primary validation path.
  const parsedMinRating =
    filters.minRating !== undefined && filters.minRating !== null && filters.minRating !== ""
      ? Number(filters.minRating)
      : null;
  const minRatingVal = Number.isFinite(parsedMinRating) ? parsedMinRating : null;

  // Empty / whitespace-only / nullish coords are "absent", but a real 0 (equator /
  // prime meridian) is valid.
  const parseCoord = (v) => {
    if (v === undefined || v === null || String(v).trim() === "") return NaN;
    return Number(v);
  };
  const latNum = parseCoord(filters.lat);
  const lngNum = parseCoord(filters.lng);
  const inLatRange = Number.isFinite(latNum) && latNum >= -90 && latNum <= 90;
  const inLngRange = Number.isFinite(lngNum) && lngNum >= -180 && lngNum <= 180;
  const hasCoords = inLatRange && inLngRange;
  // Radius is an opt-in filter: with coords we always sort by distance, but we only
  // restrict by radius when the client explicitly asks for one (clamped to 500km).
  // So "Any distance" (no radius) returns all venues nearest-first, uncapped.
  const radiusNum = Number(filters.radius);
  const radiusKm =
    hasCoords && Number.isFinite(radiusNum) && radiusNum > 0 ? Math.min(radiusNum, 500) : null;

  // Amenities: "venue has ALL selected amenities" (AND semantics per product spec).
  const amenityKeys = Array.isArray(filters.amenities)
    ? [...new Set(filters.amenities.map((a) => String(a).trim().toLowerCase()).filter(Boolean))]
    : [];
  const hasAmenityFilter = amenityKeys.length > 0;

  // Indoor → indoor + both, Outdoor → outdoor + both, unset/"both" → no restriction.
  let venueTypeValues = null;
  if (filters.venueType === "indoor") venueTypeValues = ["indoor", "both"];
  else if (filters.venueType === "outdoor") venueTypeValues = ["outdoor", "both"];

  // Availability is opt-in on the date: without a date, from/to are meaningless and are
  // ignored (mirrors the "radius without coords" precedent already established above).
  const hasAvailabilityFilter =
    typeof filters.availableDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(filters.availableDate);
  const availableFromTime = filters.availableFrom || "00:00";
  const availableToTime = filters.availableTo || "23:59";

  const rows = await sql`
    SELECT * FROM (
      SELECT
        v.id,
        v.name,
        v.address,
        COALESCE(STRING_AGG(DISTINCT s.name, ', '), '') AS sport,
        COALESCE(ROUND(AVG(vf.rating), 1), 0)::double precision AS rating,
        v.images,
        v.city,
        v.venue_type,
        -- FILTER excludes the single NULL row a venue with zero amenities produces via
        -- the LEFT JOIN below, so it gets '[]' not '[null]'. DISTINCT guards against the
        -- same row fanning out further via the unrelated sport/feedback LEFT JOINs.
        COALESCE(JSON_AGG(DISTINCT am.name) FILTER (WHERE am.name IS NOT NULL), '[]') AS amenities,
        -- Informational venue-level count of free bookable hours today: priced
        -- hourly slots within open/close, minus hours already booked. bookings are
        -- per-sport, so we count DISTINCT booked hours (an hour booked by two sports
        -- is one taken hour, not two) to avoid over-subtracting from the venue-wide
        -- pricing pool. This is an approximation, not a per-court guarantee.
        GREATEST(
          (
            SELECT COUNT(*)::int
            FROM generate_series(0, 23) AS g(h)
            WHERE make_time(g.h, 0, 0) >= v.open_time
              AND make_time(g.h + 1, 0, 0) <= v.close_time
              AND EXISTS (
                SELECT 1 FROM venue_pricing vp
                WHERE vp.venue_id = v.id
                  AND make_time(g.h, 0, 0) >= vp.start_time
                  AND make_time(g.h, 0, 0) < vp.end_time
              )
          )
          -
          (
            SELECT COUNT(DISTINCT b.start_time)::int FROM bookings b
            WHERE b.venue_id = v.id
              AND b.booking_date = (NOW() AT TIME ZONE ${BUSINESS_TZ})::date
              AND b.status != 'cancelled'
          ),
          0
        ) AS available_slots,
        COALESCE(
          (SELECT vp.price FROM venue_pricing vp
           WHERE vp.venue_id = v.id
             AND (NOW() AT TIME ZONE ${BUSINESS_TZ})::time >= vp.start_time
             AND (NOW() AT TIME ZONE ${BUSINESS_TZ})::time < vp.end_time
           ORDER BY vp.start_time ASC
           LIMIT 1),
          (SELECT MIN(vp2.price) FROM venue_pricing vp2 WHERE vp2.venue_id = v.id)
        ) AS price
        ${
          hasCoords
            ? // Haversine (km). location is POINT(longitude, latitude): [0]=lng, [1]=lat.
              // If seed/production data uses POINT(lat, lng), swap the [0]/[1] indices.
              sql`, ROUND((6371 * acos(
                LEAST(1, GREATEST(-1,
                  cos(radians(${latNum})) * cos(radians(v.location[1]))
                    * cos(radians(v.location[0]) - radians(${lngNum}))
                  + sin(radians(${latNum})) * sin(radians(v.location[1]))
                ))
              ))::numeric, 1) AS distance`
            : sql`, NULL::numeric AS distance`
        }
      FROM venues v
      LEFT JOIN venue_sports vs ON vs.venue_id = v.id
      LEFT JOIN sports s ON s.id = vs.sport_id
      LEFT JOIN venue_feedback vf ON vf.venue_id = v.id
      LEFT JOIN venue_amenities va ON va.venue_id = v.id
      LEFT JOIN amenities am ON am.id = va.amenity_id
      WHERE v.deleted_at IS NULL
        ${trimmedCity ? sql`AND LOWER(v.city) = LOWER(${trimmedCity})` : sql``}
        ${
          trimmedSport
            ? sql`AND EXISTS (
          SELECT 1
          FROM venue_sports vs2
          JOIN sports s2 ON s2.id = vs2.sport_id
          WHERE vs2.venue_id = v.id
            AND LOWER(s2.name) = LOWER(${trimmedSport})
        )`
            : sql``
        }
        ${venueTypeValues ? sql`AND v.venue_type = ANY(${venueTypeValues}::text[])` : sql``}
        ${
          hasAmenityFilter
            ? // "Venue has ALL selected amenities": count of this venue's amenities that
              // match the requested set must equal the size of the requested set. A venue
              // offering additional, non-requested amenities still matches.
              sql`AND (
          SELECT COUNT(DISTINCT a2.key)
          FROM venue_amenities va2
          JOIN amenities a2 ON a2.id = va2.amenity_id
          WHERE va2.venue_id = v.id
            AND a2.key = ANY(${amenityKeys}::text[])
        ) = ${amenityKeys.length}`
            : sql``
        }
        ${
          hasAvailabilityFilter
            ? // Mirrors getSlotsForVenue's own definition of "available" (priced hour,
              // within open/close, not booked — respecting the same stale-pending-payment
              // grace period) so the filter can never claim a venue is available when the
              // per-venue slots endpoint would show every hour in that window as taken.
              sql`AND EXISTS (
          SELECT 1
          FROM generate_series(0, 23) AS g(h)
          WHERE make_time(g.h, 0, 0) >= GREATEST(v.open_time, ${availableFromTime}::time)
            AND make_time(g.h + 1, 0, 0) <= LEAST(v.close_time, ${availableToTime}::time)
            AND EXISTS (
              SELECT 1 FROM venue_pricing vp3
              WHERE vp3.venue_id = v.id
                AND make_time(g.h, 0, 0) >= vp3.start_time
                AND make_time(g.h, 0, 0) < vp3.end_time
            )
            AND NOT EXISTS (
              SELECT 1 FROM bookings b
              WHERE b.venue_id = v.id
                AND b.booking_date = ${filters.availableDate}
                AND b.start_time = make_time(g.h, 0, 0)
                AND b.status != 'cancelled'
                AND (
                  b.payment_status != 'pending'
                  OR b.created_at >= NOW() - (${STALE_PENDING_GRACE_MINUTES} * INTERVAL '1 minute')
                )
            )
        )`
            : sql``
        }
        ${
          trimmedSearch
            ? sql`AND (
          v.name ILIKE ${"%" + trimmedSearch + "%"}
          OR v.address ILIKE ${"%" + trimmedSearch + "%"}
          OR v.city ILIKE ${"%" + trimmedSearch + "%"}
        )`
            : sql``
        }
      GROUP BY v.id, v.name, v.address
    ) sub
    WHERE 1 = 1
      ${minRatingVal !== null ? sql`AND sub.rating >= ${minRatingVal}` : sql``}
      ${maxPrice !== null ? sql`AND sub.price <= ${maxPrice}` : sql``}
      ${minPrice !== null ? sql`AND sub.price > ${minPrice}` : sql``}
      ${radiusKm !== null ? sql`AND sub.distance <= ${radiusKm}` : sql``}
    ORDER BY ${hasCoords ? sql`sub.distance ASC` : sql`sub.name`};
  `;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    address: r.address,
    city: r.city,
    images: r.images ?? [],
    sport: r.sport,
    venueType: r.venue_type,
    // Both driver backends (Neon HTTP in prod, pg in tests/local — see config/db.js)
    // auto-parse a `json` column into a JS value, but this stays defensive against either
    // returning the raw text representation instead.
    amenities: Array.isArray(r.amenities)
      ? r.amenities
      : typeof r.amenities === "string"
        ? JSON.parse(r.amenities)
        : [],
    rating: Number(r.rating),
    availableSlots: Number(r.available_slots),
    price: r.price == null ? null : Number(r.price),
    distance: r.distance == null ? null : Number(r.distance),
  }));
};

/**
 * The canonical amenity list the mobile app renders as filter chips — a single source of
 * truth (this table) rather than a hardcoded client-side list, so adding a new amenity is a
 * data change, not an app release.
 */
export const listAmenities = async () => {
  const rows = await sql`SELECT key, name FROM amenities ORDER BY name ASC`;
  return rows.map((r) => ({ key: r.key, name: r.name }));
};

/**
 * Distinct active-venue cities, for a controlled city picker (not a free-text field) — this
 * must be independent of any currently-applied venue filters (including city itself), or
 * selecting a city would collapse the picker's own option list down to just that one city.
 */
export const listVenueCities = async () => {
  const rows = await sql`
    SELECT DISTINCT city FROM venues WHERE deleted_at IS NULL ORDER BY city ASC
  `;
  return rows.map((r) => r.city);
};

export const getSlotsForVenue = async (venueId, sportId, date) => {
  const venueRows = await sql`
    SELECT open_time, close_time FROM venues WHERE id = ${venueId} AND deleted_at IS NULL
  `;
  if (!venueRows[0]) return null;

  const sportCheck = await sql`
    SELECT 1 FROM venue_sports WHERE venue_id = ${venueId} AND sport_id = ${sportId} LIMIT 1
  `;
  if (sportCheck.length === 0) {
    throw new Error("SPORT_NOT_AVAILABLE");
  }

  const { open_time, close_time } = venueRows[0];

  const [bookedRows, pricingRows] = await Promise.all([
    // A pending (unpaid) booking older than the grace period is treated as
    // abandoned and excluded here — matches the lazy-expiry write path in
    // createBooking, which actually releases such a row if someone tries to
    // book over it, so this display never promises availability that a
    // subsequent booking attempt wouldn't also honor.
    sql`
      SELECT start_time FROM bookings
      WHERE venue_id = ${venueId}
        AND sport_id = ${sportId}
        AND booking_date = ${date}
        AND status != 'cancelled'
        AND (
          payment_status != 'pending'
          OR created_at >= NOW() - (${STALE_PENDING_GRACE_MINUTES} * INTERVAL '1 minute')
        )
    `,
    sql`
      SELECT price, start_time, end_time FROM venue_pricing WHERE venue_id = ${venueId} ORDER BY start_time ASC
    `,
  ]);

  const bookedSet = new Set(bookedRows.map((r) => String(r.start_time).substring(0, 5)));

  const [openH, openM] = String(open_time).substring(0, 5).split(":").map(Number);
  const [closeH] = String(close_time).substring(0, 5).split(":").map(Number);

  // First slot starts at the next whole hour if the venue doesn't open on the hour
  const firstSlotH = openM > 0 ? openH + 1 : openH;
  // Last slot ends at closeH:00, so it must start at closeH-1 at the latest
  const lastSlotH = closeH - 1;

  const slots = [];
  for (let h = firstSlotH; h <= lastSlotH; h++) {
    const start = `${String(h).padStart(2, "0")}:00`;
    const end = `${String(h + 1).padStart(2, "0")}:00`;
    const pricing = pricingRows.find(
      (p) =>
        start >= String(p.start_time).substring(0, 5) && start < String(p.end_time).substring(0, 5),
    );
    const hasPricing = Boolean(pricing);
    slots.push({
      startTime: start,
      endTime: end,
      available: hasPricing && !bookedSet.has(start),
      price: hasPricing ? Number(pricing.price) : null,
    });
  }

  return slots;
};

/**
 * @param {number} id - venue primary key
 * @returns {Promise<object | null>}
 */
export const getVenueById = async (id) => {
  const [rows, sportsRows, pricingRows, amenitiesRows] = await Promise.all([
    sql`
      SELECT
        v.name,
        v.images,
        v.address,
        v.city,
        v.location,
        v.description,
        v.open_time,
        v.close_time,
        v.venue_type,
        (SELECT COUNT(*)::int FROM venue_feedback vf WHERE vf.venue_id = v.id) AS total_feedback,
        COALESCE(
          (SELECT ROUND(AVG(vf.rating), 1)::double precision
           FROM venue_feedback vf
           WHERE vf.venue_id = v.id),
          0
        ) AS average_feedback,
        COALESCE(
          (SELECT vp.price
           FROM venue_pricing vp
           WHERE vp.venue_id = v.id
             AND (NOW() AT TIME ZONE ${BUSINESS_TZ})::time >= vp.start_time
             AND (NOW() AT TIME ZONE ${BUSINESS_TZ})::time < vp.end_time
           ORDER BY vp.start_time ASC
           LIMIT 1),
          (SELECT MIN(vp2.price) FROM venue_pricing vp2 WHERE vp2.venue_id = v.id)
        ) AS price
      FROM venues v
      WHERE v.id = ${id} AND v.deleted_at IS NULL
    `,
    sql`
      SELECT s.id, s.name
      FROM venue_sports vs
      JOIN sports s ON s.id = vs.sport_id
      WHERE vs.venue_id = ${id}
      ORDER BY s.name
    `,
    sql`
      SELECT start_time, end_time, price
      FROM venue_pricing
      WHERE venue_id = ${id}
      ORDER BY start_time ASC
    `,
    // Own parallel query, same shape/reasoning as sportsRows above — a venue's amenities
    // are fetched independently of the main row rather than JSON_AGG'd into it, so there is
    // no join fan-out to guard against here at all (unlike listVenues, which aggregates
    // amenities alongside sports/feedback in one fanning-out GROUP BY). Returns the same
    // amenity NAME strings listVenues exposes, for one consistent `amenities: string[]`
    // API shape across both endpoints.
    sql`
      SELECT am.name
      FROM venue_amenities va
      JOIN amenities am ON am.id = va.amenity_id
      WHERE va.venue_id = ${id}
      ORDER BY am.name
    `,
  ]);

  const r = rows[0];
  if (!r) return null;

  return {
    name: r.name,
    images: r.images ?? [],
    address: r.address,
    city: r.city,
    location: r.location,
    description: r.description,
    openTime: r.open_time,
    closeTime: r.close_time,
    venueType: r.venue_type,
    totalFeedback: Number(r.total_feedback),
    averageFeedback: Number(r.average_feedback),
    price: r.price != null ? Number(r.price) : null,
    sports: sportsRows.map((s) => ({ id: s.id, name: s.name })),
    pricing: pricingRows.map((p) => ({
      startTime: String(p.start_time).slice(0, 5),
      endTime: String(p.end_time).slice(0, 5),
      price: Number(p.price),
    })),
    amenities: amenitiesRows.map((a) => a.name),
  };
};

/**
 * Atomically insert a venue + its sports + pricing in one CTE statement.
 * location is written POINT(lng, lat). Returns the full created venue.
 * @param {object} data - { name, address, city, lat, lng, openTime, closeTime,
 *   description, imageUrls: string[], sportIds: number[],
 *   pricing: {startTime,endTime,price}[] }
 */
// Splits pricing rows into the three parallel arrays the `unnest(...)` bulk-insert
// consumes. Shared by createVenue and updateVenue.
const pricingColumns = (pricing) => ({
  starts: pricing.map((p) => p.startTime),
  ends: pricing.map((p) => p.endTime),
  prices: pricing.map((p) => p.price),
});

export const createVenue = async (data) => {
  const { starts, ends, prices } = pricingColumns(data.pricing);

  const insertVenueRecord = async () => {
    return await sql`
      WITH v AS (
        INSERT INTO venues (name, address, city, location, open_time, close_time, description, images)
        VALUES (${data.name}, ${data.address}, ${data.city}, POINT(${data.lng}, ${data.lat}),
                ${data.openTime}, ${data.closeTime}, ${data.description}, ${data.imageUrls})
        RETURNING id
      ),
      s AS (
        INSERT INTO venue_sports (venue_id, sport_id)
        SELECT v.id, sid FROM v, unnest(${data.sportIds}::int[]) AS sid
      ),
      p AS (
        INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
        SELECT v.id, st, et, pr
        FROM v, unnest(${starts}::time[], ${ends}::time[], ${prices}::numeric[]) AS t(st, et, pr)
      )
      SELECT id FROM v;
    `;
  };

  let rows;
  try {
    rows = await insertVenueRecord();
  } catch (err) {
    if (err.code === "23505" || err.message?.includes("pkey")) {
      await sql`SELECT setval('venues_id_seq', (SELECT COALESCE(MAX(id), 1) FROM venues), true)`.catch(() => {});
      await sql`SELECT setval('venue_pricing_id_seq', (SELECT COALESCE(MAX(id), 1) FROM venue_pricing), true)`.catch(() => {});
      rows = await insertVenueRecord();
    } else {
      throw err;
    }
  }
  return getVenueById(rows[0].id);
};

/**
 * Current image URLs of an ACTIVE venue, or null if it doesn't exist / is
 * soft-deleted. Doubles as the existence check for updates and lets the caller
 * clean up removed images from Cloudinary.
 * @returns {Promise<string[] | null>}
 */
export const getVenueImages = async (id) => {
  const rows = await sql`SELECT images FROM venues WHERE id = ${id} AND deleted_at IS NULL`;
  return rows[0] ? (rows[0].images ?? []) : null;
};

/**
 * Update a venue's base fields, replace its sports + pricing, and set images.
 * Atomic via sql.transaction. The UPDATE is guarded by `deleted_at IS NULL`.
 * Assumes the caller has already confirmed the venue exists (see getVenueImages).
 */
export const updateVenue = async (id, data) => {
  const { starts, ends, prices } = pricingColumns(data.pricing);

  // Every statement is gated on the venue still being active (deleted_at IS NULL),
  // so if it is soft-deleted between the caller's precheck and this transaction the
  // whole update no-ops instead of rewriting a deleted venue's sports/pricing.
  await sql.transaction([
    sql`UPDATE venues SET name = ${data.name}, address = ${data.address}, city = ${data.city},
          location = POINT(${data.lng}, ${data.lat}), open_time = ${data.openTime},
          close_time = ${data.closeTime}, description = ${data.description}, images = ${data.imageUrls}
        WHERE id = ${id} AND deleted_at IS NULL`,
    sql`DELETE FROM venue_sports
        WHERE venue_id = ${id}
          AND EXISTS (SELECT 1 FROM venues WHERE id = ${id} AND deleted_at IS NULL)`,
    sql`INSERT INTO venue_sports (venue_id, sport_id)
        SELECT v.id, sid
        FROM (SELECT id FROM venues WHERE id = ${id} AND deleted_at IS NULL) v,
             unnest(${data.sportIds}::int[]) AS sid`,
    sql`DELETE FROM venue_pricing
        WHERE venue_id = ${id}
          AND EXISTS (SELECT 1 FROM venues WHERE id = ${id} AND deleted_at IS NULL)`,
    sql`INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
        SELECT v.id, st, et, pr
        FROM (SELECT id FROM venues WHERE id = ${id} AND deleted_at IS NULL) v,
             unnest(${starts}::time[], ${ends}::time[], ${prices}::numeric[]) AS t(st, et, pr)`,
  ]);

  return getVenueById(id);
};

/**
 * Soft delete: mark the venue deleted (idempotent — only affects an active row).
 * Returns { id } if a row was deleted, else null. Images/history are retained.
 */
export const softDeleteVenue = async (id) => {
  const rows = await sql`
    UPDATE venues SET deleted_at = NOW()
    WHERE id = ${id} AND deleted_at IS NULL
    RETURNING id
  `;
  return rows[0] || null;
};

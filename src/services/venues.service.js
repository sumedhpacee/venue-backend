import { sql } from "../config/db.js";

/**
 * @param {string | undefined} city       - optional; exact match on venues.city
 * @param {string | undefined} sport      - optional; e.g. "Badminton", "Cricket"
 * @param {string | undefined} priceRange - optional; "budget" | "mid" | "premium"
 * @param {string | undefined} minRating  - optional; "3.5" | "4.0" | "4.5"
 */
export const listVenues = async (city, sport, priceRange, minRating) => {
  const trimmedCity = typeof city === "string" && city.trim() ? city.trim() : null;
  const trimmedSport = typeof sport === "string" && sport.trim() ? sport.trim() : null;

  let maxPrice = null;
  let minPrice = null;
  if (priceRange === "budget") maxPrice = 600;
  else if (priceRange === "mid") maxPrice = 1000;
  else if (priceRange === "premium") minPrice = 1000;

  const minRatingVal = minRating ? parseFloat(minRating) : null;

  const rows = await sql`
    SELECT * FROM (
      SELECT
        v.id,
        v.name,
        v.address,
        COALESCE(STRING_AGG(DISTINCT s.name, ', '), '') AS sport,
        COALESCE(ROUND(AVG(vf.rating), 1), 0)::double precision AS rating,
        12 AS available_slots,
        COALESCE(
          (SELECT vp.price FROM venue_pricing vp
           WHERE vp.venue_id = v.id
             AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time >= vp.start_time
             AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time < vp.end_time
           ORDER BY vp.start_time ASC
           LIMIT 1),
          (SELECT MIN(vp2.price) FROM venue_pricing vp2 WHERE vp2.venue_id = v.id)
        ) AS price
      FROM venues v
      LEFT JOIN venue_sports vs ON vs.venue_id = v.id
      LEFT JOIN sports s ON s.id = vs.sport_id
      LEFT JOIN venue_feedback vf ON vf.venue_id = v.id
      WHERE 1 = 1
        ${trimmedCity ? sql`AND v.city = ${trimmedCity}` : sql``}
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
      GROUP BY v.id, v.name, v.address
    ) sub
    WHERE 1 = 1
      ${minRatingVal !== null ? sql`AND sub.rating >= ${minRatingVal}` : sql``}
      ${maxPrice !== null ? sql`AND sub.price <= ${maxPrice}` : sql``}
      ${minPrice !== null ? sql`AND sub.price > ${minPrice}` : sql``}
    ORDER BY sub.name;
  `;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    address: r.address,
    sport: r.sport,
    rating: Number(r.rating),
    availableSlots: Number(r.available_slots),
    price: r.price == null ? null : Number(r.price),
  }));
};

export const getSlotsForVenue = async (venueId, sportId, date) => {
  const venueRows = await sql`
    SELECT open_time, close_time FROM venues WHERE id = ${venueId}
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
    sql`
      SELECT start_time FROM bookings
      WHERE venue_id = ${venueId}
        AND sport_id = ${sportId}
        AND booking_date = ${date}
        AND status != 'cancelled'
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
  const [rows, sportsRows] = await Promise.all([
    sql`
      SELECT
        v.name,
        v.address,
        v.location,
        v.description,
        v.open_time,
        v.close_time,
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
             AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time >= vp.start_time
             AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time < vp.end_time
           ORDER BY vp.start_time ASC
           LIMIT 1),
          (SELECT MIN(vp2.price) FROM venue_pricing vp2 WHERE vp2.venue_id = v.id)
        ) AS price
      FROM venues v
      WHERE v.id = ${id}
    `,
    sql`
      SELECT s.id, s.name
      FROM venue_sports vs
      JOIN sports s ON s.id = vs.sport_id
      WHERE vs.venue_id = ${id}
      ORDER BY s.name
    `,
  ]);

  const r = rows[0];
  if (!r) return null;

  return {
    name: r.name,
    address: r.address,
    location: r.location,
    description: r.description,
    openTime: r.open_time,
    closeTime: r.close_time,
    totalFeedback: Number(r.total_feedback),
    averageFeedback: Number(r.average_feedback),
    price: r.price != null ? Number(r.price) : null,
    sports: sportsRows.map((s) => ({ id: s.id, name: s.name })),
  };
};

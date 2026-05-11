import { sql } from "../config/db.js";

/**
 * @param {string | undefined} city       - optional; exact match on venues.city
 * @param {string | undefined} sport      - optional; e.g. "Badminton", "Cricket"
 * @param {string | undefined} priceRange - optional; "budget" | "mid" | "premium"
 * @param {string | undefined} minRating  - optional; "3.5" | "4.0" | "4.5"
 */
export const listVenues = async (city, sport, priceRange, minRating) => {
  const trimmedCity  = typeof city  === "string" && city.trim()  ? city.trim()  : null;
  const trimmedSport = typeof sport === "string" && sport.trim() ? sport.trim() : null;

  let maxPrice = null;
  let minPrice = null;
  if (priceRange === "budget")  maxPrice = 600;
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
        vp.price AS price
      FROM venues v
      INNER JOIN venue_pricing vp
        ON vp.venue_id = v.id
        AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time >= vp.start_time
        AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time < vp.end_time
      LEFT JOIN venue_sports vs ON vs.venue_id = v.id
      LEFT JOIN sports s ON s.id = vs.sport_id
      LEFT JOIN venue_feedback vf ON vf.venue_id = v.id
      WHERE 1 = 1
        ${trimmedCity ? sql`AND v.city = ${trimmedCity}` : sql``}
        ${trimmedSport
          ? sql`AND EXISTS (
          SELECT 1
          FROM venue_sports vs2
          JOIN sports s2 ON s2.id = vs2.sport_id
          WHERE vs2.venue_id = v.id
            AND LOWER(s2.name) = LOWER(${trimmedSport})
        )`
          : sql``}
      GROUP BY v.id, v.name, v.address, vp.price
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
    price: Number(r.price),
  }));
};

/**
 * @param {number} id - venue primary key
 * @returns {Promise<object | null>}
 */
export const getVenueById = async (id) => {
  const rows = await sql`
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
      (
        SELECT vp.price
        FROM venue_pricing vp
        WHERE vp.venue_id = v.id
          AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time >= vp.start_time
          AND (NOW() AT TIME ZONE 'Asia/Kolkata')::time < vp.end_time
        LIMIT 1
      ) AS price
    FROM venues v
    WHERE v.id = ${id}
  `;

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
  };
};
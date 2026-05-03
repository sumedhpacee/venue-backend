import { sql } from "../config/db.js";

/**
 * @param {string | undefined} city - optional; trimmed; exact match on venues.city
 */
export const listVenues = async (city) => {
  const trimmed = typeof city === "string" ? city.trim() : "";

  const rows = trimmed
    ? await sql`
        SELECT
          v.id,
          v.name,
          v.address,
          COALESCE(STRING_AGG(s.name, ', ' ORDER BY s.name), '') AS sport,
          4.5::double precision AS rating,
          12 AS available_slots,
          1500 AS price
        FROM venues v
        LEFT JOIN venue_sports vs ON vs.venue_id = v.id
        LEFT JOIN sports s ON s.id = vs.sport_id
        WHERE v.city = ${trimmed}
        GROUP BY v.id, v.name, v.address
        ORDER BY v.name;
      `
    : await sql`
        SELECT
          v.id,
          v.name,
          v.address,
          COALESCE(STRING_AGG(s.name, ', ' ORDER BY s.name), '') AS sport,
          4.5::double precision AS rating,
          12 AS available_slots,
          1500 AS price
        FROM venues v
        LEFT JOIN venue_sports vs ON vs.venue_id = v.id
        LEFT JOIN sports s ON s.id = vs.sport_id
        GROUP BY v.id, v.name, v.address
        ORDER BY v.name;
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
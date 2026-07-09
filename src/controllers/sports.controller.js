import { sql } from "../config/db.js";

export const getSports = async (_req, res) => {
  try {
    const rows = await sql`SELECT id, name FROM sports ORDER BY name`;
    return res.json({ sports: rows.map((r) => ({ id: r.id, name: r.name })) });
  } catch (err) {
    console.error("Get sports error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch sports" });
  }
};

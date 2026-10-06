import { sql } from "../config/db.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

export const getSports = async (_req, res) => {
  try {
    const rows = await sql`SELECT id, name FROM sports ORDER BY name`;
    return res.json({ sports: rows.map((r) => ({ id: r.id, name: r.name })) });
  } catch (err) {
    return sendUnexpectedError(res, "Get sports error", err, "Failed to fetch sports");
  }
};

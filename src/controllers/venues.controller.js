import { listVenues } from "../services/venues.service.js";

/**
 * GET /venues?city=Pune
 */
export const getVenues = async (req, res) => {
  try {
    const city = req.query.city;
    const venues = await listVenues(city);
    return res.json({ venues });
  } catch (err) {
    console.error("Get venues error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch venues" });
  }
};
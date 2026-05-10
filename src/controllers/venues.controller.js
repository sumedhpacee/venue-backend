import { listVenues } from "../services/venues.service.js";

/**
 * GET /venues?city=Pune&sport=Badminton&priceRange=budget&minRating=4.0
 */
export const getVenues = async (req, res) => {
  try {
    const { city, sport, priceRange, minRating } = req.query;
    const venues = await listVenues(city, sport, priceRange, minRating);
    return res.json({ venues });
  } catch (err) {
    console.error("Get venues error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch venues" });
  }
};
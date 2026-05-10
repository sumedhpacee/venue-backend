import { getVenueById, listVenues } from "../services/venues.service.js";

/**
 * GET /api/v1/venues?city=...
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

/**
 * GET /api/v1/venues/:id
 */
export const getVenue = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ error: "Invalid venue id" });
    }
    const venue = await getVenueById(id);
    if (!venue) {
      return res.status(404).json({ error: "Venue not found" });
    }
    return res.json(venue);
  } catch (err) {
    console.error("Get venue error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch venue" });
  }
};
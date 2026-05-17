import { getVenueById, getSlotsForVenue, listVenues } from "../services/venues.service.js";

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

/**
 * GET /api/v1/venues/:id/slots?sport_id=&date=YYYY-MM-DD
 */
export const getVenueSlots = async (req, res) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id < 1) {
      return res.status(400).json({ error: "Invalid venue id" });
    }

    const { sport_id, date } = req.query;
    if (!sport_id || !date) {
      return res.status(400).json({ error: "sport_id and date are required" });
    }
    const sportId = Number.parseInt(sport_id, 10);
    if (!Number.isFinite(sportId) || sportId < 1) {
      return res.status(400).json({ error: "Invalid sport_id" });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: "date must be YYYY-MM-DD" });
    }

    const slots = await getSlotsForVenue(id, sportId, date);
    if (!slots) {
      return res.status(404).json({ error: "Venue not found" });
    }
    return res.json({ slots });
  } catch (err) {
    if (err.message === "SPORT_NOT_AVAILABLE") {
      return res.status(400).json({ error: "Given sport is not available at this venue" });
    }
    console.error("Get venue slots error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch slots" });
  }
};

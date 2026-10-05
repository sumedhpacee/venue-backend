import {
  getVenueById,
  getSlotsForVenue,
  listVenues,
  getAllSports,
  createVenue,
  getMyVenues,
} from "../services/venues.service.js";

/**
 * GET /api/v1/venues/sports
 * Returns list of available sports for venue creation and filtering.
 */
export const getSports = async (req, res) => {
  try {
    const sports = await getAllSports();
    return res.json({ sports });
  } catch (err) {
    console.error("Get sports error:", err);
    return res.status(500).json({ error: "Failed to fetch sports" });
  }
};

/**
 * GET /api/v1/venues/mine
 * Returns venues owned by authenticated user.
 */
export const getMyVenuesController = async (req, res) => {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({ error: "Unauthorized. Please login." });
  }

  try {
    const venues = await getMyVenues(userId);
    return res.json({ venues, hasVenue: venues.length > 0 });
  } catch (err) {
    console.error("Get my venues error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch user venues" });
  }
};

/**
 * POST /api/v1/venues
 * Creates first venue or new venue for the organization.
 */
export const createVenueController = async (req, res) => {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({ error: "Unauthorized. Please login." });
  }

  const {
    name,
    city,
    state,
    address,
    phone,
    sports,
    openTime,
    closeTime,
    venueType,
    description,
    location,
  } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Venue name is required" });
  }
  if (!city || !city.trim()) {
    return res.status(400).json({ error: "City is required" });
  }
  if (!sports || !Array.isArray(sports) || sports.length === 0) {
    return res.status(400).json({ error: "At least one available sport is required" });
  }

  try {
    const venues = await createVenue(userId, {
      name: name.trim(),
      city: city.trim(),
      state: state?.trim(),
      address: address?.trim(),
      phone: phone?.trim(),
      sports,
      openTime,
      closeTime,
      venueType,
      description,
      location,
    });

    return res.status(201).json({
      message: "Venue created successfully",
      venue: venues[0] || null,
      venues,
    });
  } catch (err) {
    console.error("Create venue error:", err);
    return res.status(500).json({ error: err.message || "Failed to create venue" });
  }
};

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


import {
  getVenueById,
  getSlotsForVenue,
  listVenues,
  listAmenities,
  listVenueCities,
  createVenue,
  updateVenue,
  softDeleteVenue,
  getVenueImages,
} from "../services/venues.service.js";
import { uploadBufferToCloudinary, destroyCloudinaryUrls } from "../utils/cloudinary.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

const VENUE_TYPES = ["indoor", "outdoor", "both"];

/**
 * GET /api/v1/venues?city=&sport=&priceRange=&minRating=&lat=&lng=&radius=&amenities=&venueType=&availableDate=&availableFrom=&availableTo=&search=
 *
 * See docs above router.get("/", ...) in venues.routes.js for the full documented contract.
 */
export const getVenues = async (req, res) => {
  try {
    const {
      city,
      sport,
      priceRange,
      minRating,
      lat,
      lng,
      radius,
      amenities,
      venueType,
      availableDate,
      availableFrom,
      availableTo,
      search,
    } = req.query;

    // Explicit, fail-fast validation: malformed input must be rejected with a 400, not
    // silently coerced into a filter condition that matches nothing (the previously
    // confirmed bug — parseFloat("abc") is NaN, and `rating >= NaN` is always false in
    // Postgres, returning an empty result set with no indication anything was wrong).
    let minRatingVal;
    if (minRating !== undefined) {
      const n = Number(minRating);
      if (!Number.isFinite(n)) {
        return res.status(400).json({ error: "minRating must be a number" });
      }
      minRatingVal = n;
    }

    // Distance is opt-in: both lat and lng must be present and numeric.
    let coords = {};
    if (lat !== undefined || lng !== undefined) {
      const bothPresent = lat !== undefined && lng !== undefined;
      const numeric = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
      if (bothPresent && !numeric) {
        return res.status(400).json({ error: "lat and lng must be numbers" });
      }
      if (bothPresent && numeric) {
        coords = { lat, lng, ...(radius !== undefined ? { radius } : {}) };
      }
      // Partial coords (only one present) are silently ignored.
    }

    if (venueType !== undefined && !VENUE_TYPES.includes(venueType)) {
      return res.status(400).json({ error: `venueType must be one of: ${VENUE_TYPES.join(", ")}` });
    }

    // Comma-separated list, e.g. "parking,washroom" — trimmed/lowercased/deduped in the
    // service layer; an empty/whitespace-only value here is treated as "no filter".
    const amenityKeys =
      typeof amenities === "string" && amenities.trim()
        ? amenities
            .split(",")
            .map((a) => a.trim())
            .filter(Boolean)
        : undefined;

    if (availableDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(availableDate)) {
      return res.status(400).json({ error: "availableDate must be YYYY-MM-DD" });
    }
    if (availableFrom !== undefined && !TIME_RE.test(availableFrom)) {
      return res.status(400).json({ error: "availableFrom must be HH:MM" });
    }
    if (availableTo !== undefined && !TIME_RE.test(availableTo)) {
      return res.status(400).json({ error: "availableTo must be HH:MM" });
    }
    if ((availableFrom !== undefined || availableTo !== undefined) && availableDate === undefined) {
      return res
        .status(400)
        .json({ error: "availableDate is required when availableFrom or availableTo is set" });
    }

    const venues = await listVenues({
      city,
      sport,
      priceRange,
      minRating: minRatingVal,
      ...coords,
      amenities: amenityKeys,
      venueType,
      availableDate,
      availableFrom,
      availableTo,
      search,
    });
    return res.json({ venues });
  } catch (err) {
    return sendUnexpectedError(res, "Get venues error", err, "Failed to fetch venues");
  }
};

/**
 * GET /api/v1/venues/amenities
 */
export const getAmenities = async (req, res) => {
  try {
    const amenities = await listAmenities();
    return res.json({ amenities });
  } catch (err) {
    return sendUnexpectedError(res, "Get amenities error", err, "Failed to fetch amenities");
  }
};

/**
 * GET /api/v1/venues/cities
 */
export const getCities = async (req, res) => {
  try {
    const cities = await listVenueCities();
    return res.json({ cities });
  } catch (err) {
    return sendUnexpectedError(res, "Get venue cities error", err, "Failed to fetch cities");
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
    return sendUnexpectedError(res, "Get venue error", err, "Failed to fetch venue");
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
    return sendUnexpectedError(res, "Get venue slots error", err, "Failed to fetch slots");
  }
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const parseVenueId = (param) => {
  const id = Number.parseInt(param, 10);
  return Number.isFinite(id) && id >= 1 ? id : null;
};

// Upload all multipart image files in parallel → secure URLs. On a PARTIAL
// failure, destroys the images that did upload (so none orphan) and throws.
const uploadVenueImages = async (files) => {
  const results = await Promise.allSettled(
    (files || []).map((file) => uploadBufferToCloudinary(file.buffer, "pacee/venues")),
  );
  const uploaded = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  if (results.some((r) => r.status === "rejected")) {
    await destroyCloudinaryUrls(uploaded);
    throw new Error("One or more images failed to upload");
  }
  return uploaded;
};

/**
 * Validate + normalize the multipart body. Returns { data } or { error }.
 */
export const parseVenueBody = (body) => {
  const { name, address, city, lat, lng, openTime = "06:00", closeTime = "23:00", description } = body;
  if (!name?.trim() || !address?.trim() || !city?.trim())
    return { error: "name, address and city are required" };

  const latNum = Number(lat ?? 18.5204);
  const lngNum = Number(lng ?? 73.8567);
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90)
    return { error: "lat must be between -90 and 90" };
  if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180)
    return { error: "lng must be between -180 and 180" };

  if (!TIME_RE.test(openTime || "") || !TIME_RE.test(closeTime || ""))
    return { error: "openTime/closeTime must be HH:MM" };
  if (openTime >= closeTime) return { error: "openTime must be before closeTime" };

  let sportIds;
  try {
    sportIds = typeof body.sports === "string" ? JSON.parse(body.sports) : body.sports;
  } catch {
    return { error: "sports must be a JSON array of ids" };
  }
  if (
    !Array.isArray(sportIds) ||
    sportIds.length === 0 ||
    !sportIds.every((n) => Number.isInteger(Number(n)))
  ) {
    return { error: "select at least one sport" };
  }
  // Dedupe so a repeated id can't hit the venue_sports PK and 500.
  sportIds = [...new Set(sportIds.map(Number))];

  let pricing = body.pricing;
  if (!pricing) {
    pricing = [{ startTime: openTime, endTime: closeTime, price: 1000 }];
  } else if (typeof pricing === "string") {
    try {
      pricing = JSON.parse(pricing);
    } catch {
      return { error: "pricing must be a JSON array" };
    }
  }
  if (!Array.isArray(pricing) || pricing.length === 0)
    return { error: "add at least one pricing row" };
  for (const p of pricing) {
    if (!TIME_RE.test(p.startTime || "") || !TIME_RE.test(p.endTime || ""))
      return { error: "pricing times must be HH:MM" };
    if (p.startTime >= p.endTime) return { error: "pricing startTime must be before endTime" };
    if (String(p.price).trim() === "" || !(Number(p.price) >= 0))
      return { error: "pricing price must be >= 0" };
  }

  return {
    data: {
      name: name.trim(),
      address: address.trim(),
      city: city.trim(),
      lat: latNum,
      lng: lngNum,
      openTime,
      closeTime,
      description: (description || "").trim(),
      sportIds,
      pricing: pricing.map((p) => ({
        startTime: p.startTime,
        endTime: p.endTime,
        price: Number(p.price),
      })),
    },
  };
};

/**
 * POST /api/v1/venues (admin, multipart)
 */
export const postVenue = async (req, res) => {
  let uploaded = [];
  try {
    const { data, error } = parseVenueBody(req.body);
    if (error) return res.status(400).json({ error });

    uploaded = await uploadVenueImages(req.files);
    const venue = await createVenue({ ...data, imageUrls: uploaded });
    return res.status(201).json(venue);
  } catch (err) {
    // The DB insert failed after images were uploaded — clean them up so they
    // don't orphan in Cloudinary.
    await destroyCloudinaryUrls(uploaded);
    return sendUnexpectedError(res, "Create venue error", err, "Failed to create venue");
  }
};

/**
 * PUT /api/v1/venues/:id (admin, multipart)
 */
export const putVenue = async (req, res) => {
  const id = parseVenueId(req.params.id);
  if (id == null) return res.status(400).json({ error: "Invalid venue id" });

  const { data, error } = parseVenueBody(req.body);
  if (error) return res.status(400).json({ error });

  let existingImages = [];
  if (req.body.existingImages) {
    try {
      existingImages = JSON.parse(req.body.existingImages);
    } catch {
      return res.status(400).json({ error: "existingImages must be a JSON array" });
    }
  }

  // Confirm the venue exists (active) and capture its current images so we can
  // clean up the ones the edit drops.
  const currentImages = await getVenueImages(id);
  if (currentImages == null) return res.status(404).json({ error: "Venue not found" });

  // Only keep URLs that actually belong to this venue — never trust the client to
  // inject arbitrary image URLs into the gallery.
  const keptImages = existingImages.filter((url) => currentImages.includes(url));

  let uploaded = [];
  try {
    uploaded = await uploadVenueImages(req.files);
    const imageUrls = [...keptImages, ...uploaded];
    const venue = await updateVenue(id, { ...data, imageUrls });
    if (!venue) return res.status(404).json({ error: "Venue not found" });
    // Destroy images that are no longer referenced after the edit.
    await destroyCloudinaryUrls(currentImages.filter((url) => !imageUrls.includes(url)));
    return res.json(venue);
  } catch (err) {
    await destroyCloudinaryUrls(uploaded);
    return sendUnexpectedError(res, "Update venue error", err, "Failed to update venue");
  }
};

/**
 * DELETE /api/v1/venues/:id (admin) — soft delete.
 */
export const deleteVenue = async (req, res) => {
  try {
    const id = parseVenueId(req.params.id);
    if (id == null) return res.status(400).json({ error: "Invalid venue id" });
    const deleted = await softDeleteVenue(id);
    if (!deleted) return res.status(404).json({ error: "Venue not found" });
    return res.status(204).end();
  } catch (err) {
    return sendUnexpectedError(res, "Delete venue error", err, "Failed to delete venue");
  }
};

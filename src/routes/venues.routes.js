import express from "express";
import multer from "multer";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware.js";
import {
  getVenue,
  getVenues,
  getVenueSlots,
  getAmenities,
  getCities,
  postVenue,
  putVenue,
  deleteVenue,
} from "../controllers/venues.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) =>
    file.mimetype.startsWith("image/")
      ? cb(null, true)
      : cb(new Error("Only image uploads are allowed")),
});

const router = express.Router();

/**
 * @swagger
 * /api/v1/venues:
 *   get:
 *     summary: List/filter venues
 *     tags: [Venues]
 *     parameters:
 *       - in: query
 *         name: sport
 *         schema:
 *           type: string
 *         description: Filter by sport name (case-insensitive exact match)
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         description: Filter by city (case-insensitive exact match)
 *       - in: query
 *         name: priceRange
 *         schema:
 *           type: string
 *           enum: [budget, mid, premium]
 *         description: >
 *           budget = price <= ₹600, mid = price <= ₹1000 (includes budget venues — the
 *           bands are intentionally non-exclusive tiers, not partitions), premium = price > ₹1000
 *       - in: query
 *         name: minRating
 *         schema:
 *           type: number
 *         description: Minimum average rating (e.g. 4.5). Non-numeric values return 400.
 *       - in: query
 *         name: lat
 *         schema:
 *           type: number
 *         description: Latitude, -90..90. Required together with lng to enable distance/radius.
 *       - in: query
 *         name: lng
 *         schema:
 *           type: number
 *         description: Longitude, -180..180. Required together with lat to enable distance/radius.
 *       - in: query
 *         name: radius
 *         schema:
 *           type: number
 *         description: >
 *           Max distance in km. Only applied when lat/lng are both present; clamped to 500km.
 *           Without a radius, venues are still sorted nearest-first whenever lat/lng are given.
 *       - in: query
 *         name: amenities
 *         schema:
 *           type: string
 *         description: >
 *           Comma-separated amenity keys (e.g. "parking,washroom"). A venue must have ALL
 *           listed amenities to match. See GET /api/v1/venues/amenities for the canonical list.
 *       - in: query
 *         name: venueType
 *         schema:
 *           type: string
 *           enum: [indoor, outdoor, both]
 *         description: indoor matches indoor+both venues, outdoor matches outdoor+both, both = no restriction
 *       - in: query
 *         name: availableDate
 *         schema:
 *           type: string
 *           format: date
 *         description: YYYY-MM-DD. Required for availableFrom/availableTo to take effect.
 *       - in: query
 *         name: availableFrom
 *         schema:
 *           type: string
 *         description: HH:MM, defaults to 00:00. Ignored unless availableDate is set.
 *       - in: query
 *         name: availableTo
 *         schema:
 *           type: string
 *         description: HH:MM, defaults to 23:59. Ignored unless availableDate is set.
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Case-insensitive substring match against venue name, address, or city.
 *     responses:
 *       200:
 *         description: Array of venues
 *       400:
 *         description: Invalid minRating, lat/lng, venueType, or availability parameter
 *       500:
 *         description: Server error
 */
router.get("/", getVenues);

/**
 * @swagger
 * /api/v1/venues/amenities:
 *   get:
 *     summary: List the canonical amenity keys/names venues can be filtered by
 *     tags: [Venues]
 *     responses:
 *       200:
 *         description: Array of { key, name }
 */
router.get("/amenities", getAmenities);

/**
 * @swagger
 * /api/v1/venues/cities:
 *   get:
 *     summary: List distinct cities with at least one active venue, for a controlled city picker
 *     tags: [Venues]
 *     responses:
 *       200:
 *         description: Array of city name strings
 */
router.get("/cities", getCities);

/**
 * @swagger
 * /api/v1/venues/{id}/slots:
 *   get:
 *     summary: Get available time slots for a venue on a given date
 *     tags: [Venues]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Venue ID
 *       - in: query
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           format: date
 *           example: "2026-06-01"
 *         description: Date in YYYY-MM-DD format
 *     responses:
 *       200:
 *         description: Array of available slots with pricing
 *       400:
 *         description: Missing or invalid date
 *       404:
 *         description: Venue not found
 *       500:
 *         description: Server error
 */
router.get("/:id/slots", getVenueSlots);

/**
 * @swagger
 * /api/v1/venues/{id}:
 *   get:
 *     summary: Get a single venue by ID
 *     tags: [Venues]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Venue ID
 *     responses:
 *       200:
 *         description: Venue object
 *       404:
 *         description: Venue not found
 *       500:
 *         description: Server error
 */
router.get("/:id", getVenue);

/**
 * @swagger
 * /api/v1/venues:
 *   post:
 *     summary: Create a new venue (admin only)
 *     tags: [Venues]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [name, address, city, lat, lng, openTime, closeTime, sports, pricing]
 *             properties:
 *               name:
 *                 type: string
 *               address:
 *                 type: string
 *               city:
 *                 type: string
 *               lat:
 *                 type: string
 *               lng:
 *                 type: string
 *               openTime:
 *                 type: string
 *                 example: "06:00"
 *               closeTime:
 *                 type: string
 *                 example: "23:00"
 *               description:
 *                 type: string
 *               sports:
 *                 type: string
 *                 description: JSON array of sport ids, e.g. "[1,2]"
 *               pricing:
 *                 type: string
 *                 description: JSON array of pricing rows, e.g. '[{"startTime":"07:00","endTime":"08:00","price":800}]'
 *               images:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *     responses:
 *       201:
 *         description: Venue created
 *       400:
 *         description: Invalid or missing fields
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Admin access required
 *       500:
 *         description: Server error
 */
router.post("/", requireAuth, requireAdmin, upload.array("images", 8), postVenue);
router.put("/:id", requireAuth, requireAdmin, upload.array("images", 8), putVenue);
router.delete("/:id", requireAuth, requireAdmin, deleteVenue);

export default router;

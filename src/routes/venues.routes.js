import express from "express";
import { getVenue, getVenues, getVenueSlots } from "../controllers/venues.controller.js";

const router = express.Router();

/**
 * @swagger
 * /api/v1/venues:
 *   get:
 *     summary: List all venues
 *     tags: [Venues]
 *     parameters:
 *       - in: query
 *         name: sport
 *         schema:
 *           type: string
 *         description: Filter by sport name
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         description: Filter by city
 *     responses:
 *       200:
 *         description: Array of venues
 *       500:
 *         description: Server error
 */
router.get("/", getVenues);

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

export default router;

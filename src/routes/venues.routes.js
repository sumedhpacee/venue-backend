import express from "express";
import multer from "multer";
import { requireAuth, requireAdmin } from "../middleware/auth.middleware.js";
import {
  getVenue,
  getVenues,
  getVenueSlots,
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

import express from "express";
import {
  postBooking,
  getBookings,
  getBooking,
  deleteBooking,
} from "../controllers/bookings.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { bookingWriteLimiter } from "../middleware/rateLimit.middleware.js";

const router = express.Router();

router.use(requireAuth);

/**
 * @swagger
 * /api/v1/bookings/me:
 *   get:
 *     summary: Get all bookings for the authenticated user
 *     tags: [Bookings]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of bookings
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me", getBookings);

/**
 * @swagger
 * /api/v1/bookings:
 *   post:
 *     summary: Create a new booking
 *     tags: [Bookings]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [venueId, bookingDate, startTime, endTime]
 *             properties:
 *               venueId:
 *                 type: integer
 *               bookingDate:
 *                 type: string
 *                 format: date
 *                 example: "2026-06-01"
 *               startTime:
 *                 type: string
 *                 example: "10:00"
 *               endTime:
 *                 type: string
 *                 example: "11:00"
 *     responses:
 *       201:
 *         description: Booking created
 *       400:
 *         description: Missing or invalid fields
 *       401:
 *         description: Missing or invalid token
 *       409:
 *         description: Slot already booked
 *       500:
 *         description: Server error
 */
router.post("/", bookingWriteLimiter, postBooking);

/**
 * @swagger
 * /api/v1/bookings/{id}:
 *   get:
 *     summary: Get a single booking by ID (ownership-scoped)
 *     tags: [Bookings]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Booking ID
 *     responses:
 *       200:
 *         description: Booking object
 *       400:
 *         description: Invalid booking ID
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Booking not found (or not owned by the authenticated user)
 *       500:
 *         description: Server error
 */
router.get("/:id", getBooking);

/**
 * @swagger
 * /api/v1/bookings/{id}:
 *   delete:
 *     summary: Cancel a booking (soft delete)
 *     tags: [Bookings]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *         description: Booking ID
 *     responses:
 *       200:
 *         description: Booking cancelled
 *       401:
 *         description: Missing or invalid token
 *       403:
 *         description: Not authorized to cancel this booking
 *       404:
 *         description: Booking not found
 *       500:
 *         description: Server error
 */
router.delete("/:id", deleteBooking);

export default router;

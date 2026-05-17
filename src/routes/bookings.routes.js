import express from "express";
import { postBooking, getBookings, deleteBooking } from "../controllers/bookings.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(requireAuth);

router.get("/me", getBookings);
router.post("/", postBooking);
router.delete("/:id", deleteBooking);

export default router;

import express from "express";
import { postBooking, getBookings, deleteBooking } from "../controllers/bookings.controller.js";

const router = express.Router();

router.get("/:user_id", getBookings);
router.post("/", postBooking);
router.delete("/:id", deleteBooking);

export default router;

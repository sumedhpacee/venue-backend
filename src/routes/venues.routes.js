import express from "express";
import { getVenue, getVenues, getVenueSlots } from "../controllers/venues.controller.js";

const router = express.Router();

router.get("/", getVenues);
router.get("/:id/slots", getVenueSlots);
router.get("/:id", getVenue);

export default router;

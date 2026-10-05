import express from "express";
import {
  getVenue,
  getVenues,
  getVenueSlots,
  getSports,
  createVenueController,
  getMyVenuesController,
} from "../controllers/venues.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/sports", getSports);
router.get("/mine", requireAuth, getMyVenuesController);
router.post("/", requireAuth, createVenueController);
router.get("/", getVenues);
router.get("/:id/slots", getVenueSlots);
router.get("/:id", getVenue);

export default router;


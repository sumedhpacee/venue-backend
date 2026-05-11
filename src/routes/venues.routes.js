import express from "express";
import { getVenue, getVenues } from "../controllers/venues.controller.js";

const router = express.Router();

router.get("/", getVenues);
router.get("/:id", getVenue);

export default router;
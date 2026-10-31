import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getOverview,
  getVenueProfile,
  updateVenueProfile,
} from "../controllers/venue-dashboard.controller.js";
import {
  getSports,
  getMine,
  setupVenue,
  syncStaff,
  getSetupStatus,
  completeSetup,
} from "../controllers/venue-bootstrap.controller.js";

const router = express.Router();

router.get("/sports", getSports);

router.use(requireVenueAuth);

router.post("/sync", syncStaff);
router.get("/setup/status", getSetupStatus);
router.post("/setup/complete", completeSetup);
router.post("/setup", setupVenue);
router.get("/mine", getMine);

router.get("/overview", loadVenueAccess, requirePermission("reports.read", "bookings.read"), getOverview);
router.get("/venue", loadVenueAccess, requirePermission("venue.read"), getVenueProfile);
router.put("/venue", loadVenueAccess, requirePermission("venue.update"), updateVenueProfile);

export default router;

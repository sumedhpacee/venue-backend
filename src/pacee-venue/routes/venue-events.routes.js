import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-events.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("events.read"), c.listEvents);
router.post("/", requirePermission("events.manage"), c.createEvent);

router.get("/:id/registrations", requirePermission("events.read"), c.listEventRegistrations);
router.post("/:id/registrations", requirePermission("events.manage"), c.registerForEvent);
router.post(
  "/:id/registrations/:registrationId/cancel",
  requirePermission("events.manage"),
  c.cancelEventRegistration
);

router.get("/:id", requirePermission("events.read"), c.getEvent);
router.patch("/:id", requirePermission("events.manage"), c.updateEvent);
router.post("/:id/archive", requirePermission("events.manage"), c.archiveEvent);

export default router;

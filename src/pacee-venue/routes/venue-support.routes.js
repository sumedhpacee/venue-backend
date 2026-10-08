import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-support.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/tickets", requirePermission("support.read"), c.listSupportTickets);
router.get("/tickets/:id", requirePermission("support.read"), c.getSupportTicket);
router.post("/tickets", requirePermission("support.manage"), c.createSupportTicket);
router.patch("/tickets/:id", requirePermission("support.manage"), c.updateSupportTicket);

export default router;

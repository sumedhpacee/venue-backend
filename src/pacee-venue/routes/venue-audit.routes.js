import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-audit.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess, requirePermission("audit.read"));

router.get("/", c.listAuditLogs);
router.get("/:id", c.getAuditLog);

export default router;

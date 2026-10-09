/**
 * VenueOS — Bulk Agreements Routes
 */
import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-bulk-agreements.controller.js";

const router = express.Router();

router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("bookings.read"), c.listBulkAgreements);
router.post("/", requirePermission("bookings.create"), c.createBulkAgreement);
router.get("/:id", requirePermission("bookings.read"), c.getBulkAgreement);
router.patch("/:id", requirePermission("bookings.create"), c.updateBulkAgreement);
router.delete("/:id", requirePermission("bookings.cancel"), c.deleteBulkAgreement);

export default router;

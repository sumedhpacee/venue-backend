/**
 * ============================================================
 * PACEE-Venue — Staff Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/staff
 *
 * Endpoints:
 *   GET    /       → List all active staff
 *   POST   /       → Add a new staff member
 *   PUT    /:id    → Update a staff member
 *   DELETE /:id    → Soft-delete a staff member
 * ============================================================
 */

import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  listStaff,
  addStaff,
  editStaff,
  removeStaff,
}                       from "../controllers/venue-staff.controller.js";

const router = express.Router();

router.use(requireVenueAuth);

router.get("/",       listStaff);
router.post("/",      addStaff);
router.put("/:id",    editStaff);
router.delete("/:id", removeStaff);

export default router;

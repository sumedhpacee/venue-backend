/**
 * ============================================================
 * PACEE-Venue — Customers Routes
 * ============================================================
 *
 * Mounted at: /api/v1/venue-dashboard/customers
 *
 * Endpoints:
 *   GET  /              → Paginated customer list
 *   GET  /:id/history   → Booking history for a specific customer
 * ============================================================
 */

import express          from "express";
import { requireAuth }  from "../../middleware/auth.middleware.js";
import {
  listCustomers,
  getCustomerHistory,
}                       from "../controllers/venue-customers.controller.js";

const router = express.Router();

router.use(requireAuth);

router.get("/",              listCustomers);
router.get("/:id/history",   getCustomerHistory);

export default router;

/**
 * ============================================================
 * PACEE-Venue Backend Module — Entry Point
 * ============================================================
 *
 * This file is the single mount point for ALL venue-dashboard
 * (organisation-facing) API routes.
 *
 * It is imported once inside src/app.js and mounted at:
 *   /api/v1/venue-dashboard
 *
 * Auth: All routes use requireVenueAuth (venue-auth.middleware.js)
 *   which supports both VenueOS staff_accounts and PACEE owner flow.
 *
 * Route map:
 *   /                  → dashboard overview & venue profile
 *   /bookings          → booking management
 *   /pricing           → pricing rules + direct venue_pricing slots
 *   /calendar          → availability calendar
 *   /staff             → staff directory (venue_staff)
 *   /customers         → customers + walk-in registration
 *   /reviews           → review management
 *   /reports           → analytics & reports
 *   /facilities        → facility CRUD + allocation management
 *   /invoices          → invoice management
 *   /payments          → payment listing + refund requests
 * ============================================================
 */

import express from "express";

// ── Route modules ────────────────────────────────────────────
import dashboardRoutes   from "./routes/venue-dashboard.routes.js";
import bookingsRoutes    from "./routes/venue-bookings.routes.js";
import pricingRoutes     from "./routes/venue-pricing.routes.js";
import calendarRoutes    from "./routes/venue-calendar.routes.js";
import staffRoutes       from "./routes/venue-staff.routes.js";
import customersRoutes   from "./routes/venue-customers.routes.js";
import reviewsRoutes     from "./routes/venue-reviews.routes.js";
import reportsRoutes     from "./routes/venue-reports.routes.js";
import facilitiesRoutes  from "./routes/venue-facilities.routes.js";
import invoicesRoutes    from "./routes/venue-invoices.routes.js";
import paymentsRoutes    from "./routes/venue-payments.routes.js";

const router = express.Router();

router.use("/",           dashboardRoutes);
router.use("/bookings",   bookingsRoutes);
router.use("/pricing",    pricingRoutes);
router.use("/calendar",   calendarRoutes);
router.use("/staff",      staffRoutes);
router.use("/customers",  customersRoutes);
router.use("/reviews",    reviewsRoutes);
router.use("/reports",    reportsRoutes);
router.use("/facilities", facilitiesRoutes);
router.use("/invoices",   invoicesRoutes);
router.use("/payments",   paymentsRoutes);

export default router;

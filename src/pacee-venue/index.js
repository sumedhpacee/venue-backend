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
 * Isolation principle:
 *   - Nothing in this folder touches the consumer-app routes.
 *   - Shared utilities (db, firebase-admin, requireAuth) are
 *     imported from the parent src/ layer — they are NOT
 *     duplicated here.
 * ============================================================
 */

import express from "express";

// ── Route modules ────────────────────────────────────────────
import dashboardRoutes  from "./routes/venue-dashboard.routes.js";
import bookingsRoutes   from "./routes/venue-bookings.routes.js";
import pricingRoutes    from "./routes/venue-pricing.routes.js";
import calendarRoutes   from "./routes/venue-calendar.routes.js";
import staffRoutes      from "./routes/venue-staff.routes.js";
import customersRoutes  from "./routes/venue-customers.routes.js";
import reviewsRoutes    from "./routes/venue-reviews.routes.js";
import reportsRoutes    from "./routes/venue-reports.routes.js";

const router = express.Router();

// ── Mount each domain under a logical sub-path ───────────────
//
//  Base: /api/v1/venue-dashboard
//  ├── /                → dashboard overview & venue profile
//  ├── /bookings        → booking management
//  ├── /pricing         → pricing slot management
//  ├── /calendar        → availability calendar
//  ├── /staff           → staff management
//  ├── /customers       → customer management
//  ├── /reviews         → review management
//  └── /reports         → analytics & reports

router.use("/",          dashboardRoutes);
router.use("/bookings",  bookingsRoutes);
router.use("/pricing",   pricingRoutes);
router.use("/calendar",  calendarRoutes);
router.use("/staff",     staffRoutes);
router.use("/customers", customersRoutes);
router.use("/reviews",   reviewsRoutes);
router.use("/reports",   reportsRoutes);

export default router;

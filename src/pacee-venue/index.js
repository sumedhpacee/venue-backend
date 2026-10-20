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
 *   VenueOS staff_accounts on NEW_VENUE_DB_URL only (standalone).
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
import orgRoutes         from "./routes/venue-org.routes.js";
import rolesRoutes       from "./routes/venue-roles.routes.js";
import invitesRoutes     from "./routes/venue-invites.routes.js";
import membershipsRoutes from "./routes/venue-memberships.routes.js";
import academiesRoutes   from "./routes/venue-academies.routes.js";
import academyBatchesRoutes from "./routes/venue-academy-batches.routes.js";
import equipmentRoutes   from "./routes/venue-equipment.routes.js";
import equipmentIssuesRoutes from "./routes/venue-equipment-issues.routes.js";
import maintenanceRoutes from "./routes/venue-maintenance.routes.js";
import eventsRoutes      from "./routes/venue-events.routes.js";
import settlementsRoutes from "./routes/venue-settlements.routes.js";
import venueSetupRoutes  from "./routes/venue-setup.routes.js";
import campaignsRoutes   from "./routes/venue-campaigns.routes.js";
import growthCreditsRoutes from "./routes/venue-growth-credits.routes.js";
import adWalletRoutes    from "./routes/venue-ad-wallet.routes.js";
import auditRoutes       from "./routes/venue-audit.routes.js";
import supportRoutes     from "./routes/venue-support.routes.js";
import bulkAgreementsRoutes from "./routes/venue-bulk-agreements.routes.js";

const router = express.Router();

router.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    module: "venue-dashboard",
    firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "not_set",
    timestamp: new Date().toISOString(),
  });
});

router.use("/",             dashboardRoutes);
router.use("/organisation", orgRoutes);
router.use("/roles",        rolesRoutes);
router.use("/invites",      invitesRoutes);
router.use("/bookings",     bookingsRoutes);
router.use("/pricing",      pricingRoutes);
router.use("/calendar",     calendarRoutes);
router.use("/staff",        staffRoutes);
router.use("/customers",    customersRoutes);
router.use("/reviews",      reviewsRoutes);
router.use("/reports",      reportsRoutes);
router.use("/facilities",   facilitiesRoutes);
router.use("/invoices",     invoicesRoutes);
router.use("/payments",     paymentsRoutes);
router.use("/memberships",  membershipsRoutes);
router.use("/academies",    academiesRoutes);
router.use("/academy-batches", academyBatchesRoutes);
router.use("/equipment",    equipmentRoutes);
router.use("/equipment-issues", equipmentIssuesRoutes);
router.use("/maintenance",  maintenanceRoutes);
router.use("/events",       eventsRoutes);
router.use("/settlements",  settlementsRoutes);
router.use("/venue-setup",  venueSetupRoutes);
router.use("/campaigns",    campaignsRoutes);
router.use("/growth-credits", growthCreditsRoutes);
router.use("/ad-wallet",    adWalletRoutes);
router.use("/support",      supportRoutes);
router.use("/audit-logs",   auditRoutes);
router.use("/bulk-agreements", bulkAgreementsRoutes);

export default router;

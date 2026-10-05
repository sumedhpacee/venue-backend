import express from "express";
import cors from "cors";

import authRoutes from "./routes/auth.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import venuesRoutes from "./routes/venues.routes.js";
import bookingsRoutes from "./routes/bookings.routes.js";
import { sql } from "./config/db.js";

// ── PACEE-Venue dashboard module ─────────────────────────────
// All venue-owner (organisation) API routes live here.
// Completely isolated from the consumer-app routes above.
import venueModuleRoutes from "./pacee-venue/index.js";

const app = express();

app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://localhost:3002",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:3001",
      "http://127.0.0.1:3002",
      "https://pacee.in",
      "https://www.pacee.in",
      "https://pacee-backend.onrender.com",
      "https://pacee-backend.onrender.com/",
    ],
    credentials: true,
  }),

);

app.use(express.json());

// Root route — liveness, readiness & database connectivity
app.get("/", async (req, res) => {
  const health = {
    message: "Welcome to PACEE API!",
    liveness: { status: "alive", uptime: `${Math.floor(process.uptime())}s` },
    readiness: { status: "ready" },
    database: { status: "unknown" },
    timestamp: new Date().toISOString(),
  };

  try {
    const start = Date.now();
    await sql`SELECT 1`;
    health.database = { status: "connected", latencyMs: Date.now() - start };
  } catch (err) {
    health.readiness.status = "not_ready";
    health.database = { status: "disconnected", error: err.message };
  }

  const statusCode = health.readiness.status === "ready" ? 200 : 503;
  res.status(statusCode).json(health);
});

// ── Consumer-app routes (PACEE main app) ────────────────────
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/venues", venuesRoutes);
app.use("/api/v1/bookings", bookingsRoutes);

// ── PACEE-Venue dashboard routes ─────────────────────────────
// Isolated module for the venue owner / organisation dashboard.
// Base path: /api/v1/venue-dashboard
app.use("/api/v1/venue-dashboard", venueModuleRoutes);

export default app;

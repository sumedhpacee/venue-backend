import express from "express";
import cors from "cors";
import helmet from "helmet";
import multer from "multer";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger.js";
import { checkOrigin } from "./config/corsOrigins.js";
import { requestId } from "./middleware/requestId.middleware.js";

import authRoutes from "./routes/auth.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import venuesRoutes from "./routes/venues.routes.js";
import bookingsRoutes from "./routes/bookings.routes.js";
<<<<<<< HEAD
=======
import paymentsRoutes from "./routes/payments.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import matchesRoutes from "./routes/matches.routes.js";
import notificationsRoutes from "./routes/notifications.routes.js";
import discoverRoutes from "./routes/discover.routes.js";
import groupsRoutes from "./routes/groups.routes.js";
import sportsRoutes from "./routes/sports.routes.js";
import competitiveRatingRoutes from "./routes/competitiveRating.routes.js";
import playCallsRoutes from "./routes/playCalls.routes.js";
import blocksRoutes from "./routes/blocks.routes.js";
import reportsRoutes from "./routes/reports.routes.js";
>>>>>>> origin/dev
import { sql } from "./config/db.js";

// ── PACEE-Venue dashboard module ─────────────────────────────
// All venue-owner (organisation) API routes live here.
// Completely isolated from the consumer-app routes above.
import venueModuleRoutes from "./pacee-venue/index.js";

const app = express();

<<<<<<< HEAD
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
=======
app.use(requestId);
>>>>>>> origin/dev

// Lightweight access log: method, route, status, duration, request ID.
// Deliberately not a logging framework — matches the existing
// console.error("Context:", err) convention, just for successful/expected
// requests too. Never logs headers/body, so no risk of an Authorization
// header, token, or secret ending up in logs.
app.use((req, res, next) => {
  const start = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - start;
    console.log(`[${req.id}] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  next();
});

app.use(helmet());

app.use(
  cors({
    origin: checkOrigin,
    credentials: true,
  }),
);

// `verify` stashes the raw request bytes on req.rawBody alongside the usual
// parsed req.body — needed by the Razorpay webhook route to HMAC the exact
// bytes Razorpay signed (JSON.stringify(req.body) is not guaranteed to
// reproduce the original byte sequence). Negligible cost for every other route.
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.get("/api/docs.json", (_req, res) => res.json(swaggerSpec));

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
<<<<<<< HEAD

// ── PACEE-Venue dashboard routes ─────────────────────────────
// Isolated module for the venue owner / organisation dashboard.
// Base path: /api/v1/venue-dashboard
app.use("/api/v1/venue-dashboard", venueModuleRoutes);
=======
// paymentsRoutes defines its own full paths (/bookings/:id/..., /payments/webhook)
// so it's mounted at the bare /api/v1 root — see payments.routes.js.
app.use("/api/v1", paymentsRoutes);
app.use("/api/v1/chat", chatRoutes);
app.use("/api/v1/matches", matchesRoutes);
app.use("/api/v1/notifications", notificationsRoutes);

app.use("/api/v1/discover", discoverRoutes);
app.use("/api/v1/groups", groupsRoutes);
app.use("/api/v1/sports", sportsRoutes);
// competitiveRatingRoutes defines its own full paths (/matches/:matchId/...,
// /competitive-rating/...) so it's mounted at the bare /api/v1 root, same
// convention as paymentsRoutes above.
app.use("/api/v1", competitiveRatingRoutes);
app.use("/api/v1/play-calls", playCallsRoutes);
app.use("/api/v1/users", blocksRoutes);
app.use("/api/v1/reports", reportsRoutes);

// Terminal error handler — turn multer/upload rejections (file too large, wrong
// type, too many files) into JSON 400s instead of Express's default HTML 500.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError || err?.message === "Only image uploads are allowed") {
    return res.status(400).json({ error: err.message });
  }
  if (err?.message === "Not allowed by CORS") {
    return res.status(403).json({ error: err.message });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large" });
  }
  console.error("Unhandled error:", err);
  return res.status(500).json({ error: "Internal server error" });
});
>>>>>>> origin/dev

export default app;

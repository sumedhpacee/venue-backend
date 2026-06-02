import express from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger.js";

import authRoutes from "./routes/auth.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import venuesRoutes from "./routes/venues.routes.js";
import bookingsRoutes from "./routes/bookings.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import matchesRoutes from "./routes/matches.routes.js";
import { sql } from "./config/db.js";

const app = express();

app.use(
  cors({
    origin: [
      "http://localhost:3000", // local dev
      "https://pacee.in", // production
      "https://www.pacee.in", // production www
      "https://pacee-backend.onrender.com",
      "https://pacee-backend.onrender.com/",
    ],
    credentials: true,
  }),
);

app.use(express.json());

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

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/profile", profileRoutes);
app.use("/api/v1/venues", venuesRoutes);
app.use("/api/v1/bookings", bookingsRoutes);
app.use("/api/v1/chat", chatRoutes);
app.use("/api/v1/matches", matchesRoutes);



export default app;

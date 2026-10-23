import { venueDb } from "../../config/db-venue.js";

const baseHealth = () => ({
  module: "venue-dashboard",
  timestamp: new Date().toISOString(),
});

export const getVenueLiveness = (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    ...baseHealth(),
    liveness: { status: "alive", uptime: `${Math.floor(process.uptime())}s` },
  });
};

export const createVenueReadinessHandler =
  ({ db = venueDb, now = Date.now } = {}) =>
  async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const startedAt = now();

    try {
      await db`SELECT 1`;
      return res.status(200).json({
        ...baseHealth(),
        readiness: { status: "ready" },
        database: { status: "connected", latencyMs: Math.max(0, now() - startedAt) },
      });
    } catch {
      return res.status(503).json({
        ...baseHealth(),
        readiness: { status: "not_ready" },
        database: { status: "disconnected" },
      });
    }
  };

export const getVenueReadiness = createVenueReadinessHandler();

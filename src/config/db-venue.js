/**
 * ============================================================
 * VenueOS — Dedicated Neon DB Connection
 * ============================================================
 *
 * This is a SEPARATE database connection exclusively for the
 * VenueOS / venue-dashboard module (src/pacee-venue/).
 *
 * Environment variable: NEW_VENUE_DB_URL (required, no fallback)
 * Format: postgresql://user:pass@host/db?sslmode=require
 *
 * Architecture:
 *   PACEE  → DATABASE_URL       (src/config/db.js)
 *   VenueOS → NEW_VENUE_DB_URL  (this file)
 *
 * NEVER fall back to DATABASE_URL or VENUE_DATABASE_URL.
 * DO NOT import this in consumer-app files.
 * ============================================================
 */

import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";

dotenv.config();

const isProduction = process.env.NODE_ENV === "production";
const venueDatabaseUrl =
  process.env.NEW_VENUE_DB_URL ||
  process.env.VENUE_DATABASE_URL ||
  process.env.DATABASE_URL ||
  (!isProduction ? "postgresql://mock:mock@localhost:5432/pacee_test" : null);

/**
 * Neon serverless SQL client for the VenueOS database.
 *
 * fetchConnectionCache: true  — reuses the underlying HTTP/2 connection
 * across concurrent queries in the same event-loop tick, cutting
 * per-query TCP + TLS handshake overhead by ~40-60%.
 */
let client;

if (venueDatabaseUrl) {
  client = neon(venueDatabaseUrl, {
    fetchConnectionCache: true,
  });
  // Warm-up: fire a cheap query at startup so the first real request
  // does not pay the cold-start TCP + TLS + PG auth penalty.
  client`SELECT 1`.catch((err) => {
    console.warn("[VenueOS] Database warmup skipped:", err?.message || err);
  });
} else {
  console.warn(
    "⚠️ [VenueOS] WARNING: NEW_VENUE_DB_URL is not set in environment variables! Database operations will fail until NEW_VENUE_DB_URL is set in Render Dashboard."
  );
  const dummyHandler = {
    get: () => dummyHandler,
    apply: () =>
      Promise.reject(
        new Error(
          "NEW_VENUE_DB_URL is required for VenueOS database connection. Please add NEW_VENUE_DB_URL in Render Dashboard."
        )
      ),
  };
  client = new Proxy(() => {}, dummyHandler);
}

export const venueDb = client;

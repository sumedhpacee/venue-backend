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

import "./neon-dns-fallback.js";
import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { resolveVenueDatabaseUrl } from "./venue-db-safety.js";

dotenv.config();

const venueDatabaseUrl = resolveVenueDatabaseUrl(process.env);

/**
 * Neon serverless SQL client for the VenueOS database.
 *
 * fetchConnectionCache: true  — reuses the underlying HTTP/2 connection
 * across concurrent queries in the same event-loop tick, cutting
 * per-query TCP + TLS handshake overhead by ~40-60%.
 */
const client = neon(venueDatabaseUrl, {
  fetchConnectionCache: true,
});

if (process.env.NODE_ENV !== "test") {
  // Warm-up: fire a cheap query at startup so the first real request
  // does not pay the cold-start TCP + TLS + PG auth penalty.
  client`SELECT 1`.catch((err) => {
    console.warn("[VenueOS] Database warmup skipped:", err?.message || err);
  });
}

export const venueDb = client;

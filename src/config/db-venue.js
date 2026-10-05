/**
 * ============================================================
 * PACEE-Venue — Dedicated Neon DB Connection
 * ============================================================
 *
 * This is a SEPARATE database connection exclusively for the
 * PACEE-Venue dashboard module (src/pacee-venue/).
 *
 * Why a separate connection?
 *  - The venue dashboard runs against its own Neon project /
 *    branch so that:
 *      1. Schema migrations for venue features don't affect
 *         the consumer-app database.
 *      2. Connection pool limits are managed independently.
 *      3. The two apps can be scaled or moved independently.
 *
 * Environment variable: VENUE_DATABASE_URL
 * Format: postgresql://user:pass@host/db?sslmode=require
 *
 * DO NOT import this in consumer-app files.
 * Consumer-app code uses src/config/db.js (DATABASE_URL).
 * ============================================================
 */

import { neon } from "@neondatabase/serverless";
import dotenv   from "dotenv";

dotenv.config();

if (!process.env.VENUE_DATABASE_URL) {
  console.warn(
    "⚠️  VENUE_DATABASE_URL is not set. " +
    "All /api/v1/venue-dashboard/* routes will fail until it is configured."
  );
}

/**
 * Neon serverless SQL client for the PACEE-Venue database.
 *
 * Usage (inside pacee-venue services):
 *   import { venueDb } from "../../config/db-venue.js";
 *   const rows = await venueDb`SELECT * FROM ...`;
 */
export const venueDb = neon(
  process.env.VENUE_DATABASE_URL || process.env.DATABASE_URL // fallback to main DB if not set
);

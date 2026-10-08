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

const venueDatabaseUrl = process.env.NEW_VENUE_DB_URL;

if (!venueDatabaseUrl) {
  throw new Error(
    "NEW_VENUE_DB_URL is required for VenueOS database connection"
  );
}

/**
 * Neon serverless SQL client for the VenueOS database.
 *
 * Usage (inside pacee-venue services):
 *   import { venueDb } from "../../config/db-venue.js";
 *   const rows = await venueDb`SELECT * FROM ...`;
 */
export const venueDb = neon(venueDatabaseUrl);

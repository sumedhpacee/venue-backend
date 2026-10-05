/**
 * Quick connectivity test for both Neon DB connections.
 * Run: node test-db-connections.js
 */
import { sql }     from "./src/config/db.js";
import { venueDb } from "./src/config/db-venue.js";

console.log("Testing DB connections...\n");

try {
  const r1 = await sql`SELECT NOW() AS now`;
  console.log("✅ DATABASE_URL (main app)     →", r1[0].now);
} catch (e) {
  console.error("❌ DATABASE_URL failed         →", e.message);
}

try {
  const r2 = await venueDb`SELECT NOW() AS now`;
  console.log("✅ VENUE_DATABASE_URL (venue)  →", r2[0].now);
} catch (e) {
  console.error("❌ VENUE_DATABASE_URL failed   →", e.message);
}

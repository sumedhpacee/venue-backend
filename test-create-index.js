import { venueDb } from "./src/config/db-venue.js";

async function main() {
  await venueDb`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_pricing_slot
    ON venue_pricing (venue_id, start_time, end_time);
  `;
  console.log("Unique index uq_venue_pricing_slot created/verified successfully.");
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });

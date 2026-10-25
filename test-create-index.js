import { assertVenueIntegrationSafety } from "./src/config/venue-integration-safety.js";

async function main() {
  assertVenueIntegrationSafety(process.env, {
    operation: "VenueOS pricing index verification",
    requireFirebase: false,
    requireApi: false,
  });
  const { venueDb } = await import("./src/config/db-venue.js");
  await venueDb`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_pricing_slot
    ON venue_pricing (venue_id, start_time, end_time);
  `;
  console.log("Unique index uq_venue_pricing_slot created/verified successfully.");
  process.exit(0);
}

main().catch(e => { console.error(e); process.exit(1); });

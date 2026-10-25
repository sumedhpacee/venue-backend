import { assertVenueIntegrationSafety } from "./src/config/venue-integration-safety.js";

async function main() {
  assertVenueIntegrationSafety(process.env, {
    operation: "VenueOS pricing integration verification",
    requireFirebase: false,
    requireApi: false,
  });
  const { venueDb } = await import("./src/config/db-venue.js");
  const { createPricingRule, updatePricingRule, getPricingRules } = await import(
    "./src/pacee-venue/services/venue-pricing.service.js"
  );
  const venueId = 17;
  console.log("Testing pricing rule creation with active status...");

  const activeRule = await createPricingRule(venueId, {
    startTime: "06:00",
    endTime: "09:00",
    price: 950,
    status: "active",
    name: "Morning Peak Batch"
  });
  console.log("Created active rule successfully:", activeRule);

  console.log("\nTesting updating rule...");
  const updated = await updatePricingRule(activeRule.id, venueId, {
    price: 1100,
    status: "active",
    name: "Morning Super Peak"
  });
  console.log("Updated rule successfully:", updated);

  const rules = await getPricingRules(venueId);
  console.log(`\nVenue ${venueId} has ${rules.length} rules.`);

  const vpRows = await venueDb`
    SELECT id, venue_id, start_time, end_time, price
    FROM venue_pricing
    WHERE venue_id = ${venueId};
  `;
  console.log("Synced venue_pricing row:", vpRows);

  process.exit(0);
}

main().catch(e => { console.error("Test failed:", e); process.exit(1); });

import { venueDb } from "./src/config/db-venue.js";
import { createPricingRule, updatePricingRule, getPricingRules } from "./src/pacee-venue/services/venue-pricing.service.js";

async function main() {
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

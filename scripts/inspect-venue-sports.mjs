import { venueDb } from "../src/config/db-venue.js";

async function main() {
  const vsCols = await venueDb`
    SELECT column_name, data_type, is_nullable 
    FROM information_schema.columns 
    WHERE table_name = 'venue_sports'
  `;
  console.log("venue_sports columns:", vsCols);

  const vsConstraints = await venueDb`
    SELECT conname, contype 
    FROM pg_constraint 
    WHERE conrelid = 'venue_sports'::regclass;
  `;
  console.log("venue_sports constraints:", vsConstraints);

  process.exit(0);
}
main().catch(console.error);

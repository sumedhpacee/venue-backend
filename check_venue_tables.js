import { venueDb } from "./src/config/db-venue.js";

async function checkVenueTables() {
  const tables = await venueDb`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public'
  `;
  console.log("ALL VENUE TABLES:", tables.map(t => t.table_name));
  process.exit(0);
}

checkVenueTables();

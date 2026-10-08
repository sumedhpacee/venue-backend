import { venueDb } from "./src/config/db-venue.js";

async function auditVenueDb() {
  console.log("=========================================");
  console.log("   AUDITING NEON DB (NEW_VENUE_DB_URL)   ");
  console.log("=========================================\n");

  const tableStats = [];
  try {
    const tables = await venueDb`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      ORDER BY table_name;
    `;

    console.log(`Found ${tables.length} tables in public schema:\n`);

    for (const { table_name } of tables) {
      try {
        const rows = await venueDb.query(`SELECT COUNT(*) FROM "${table_name}"`);
        tableStats.push({ "Table Name": table_name, "Row Count": Number(rows[0].count) });
      } catch (err) {
        tableStats.push({ "Table Name": table_name, "Row Count": err.message });
      }
    }

    console.table(tableStats);

  } catch (err) {
    console.error("Failed to audit Venue DB:", err.message);
  } finally {
    process.exit(0);
  }
}

auditVenueDb();

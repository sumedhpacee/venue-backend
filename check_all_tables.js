import { sql } from "./src/config/db.js";

async function checkAllTables() {
  const tables = await sql`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public'
  `;
  console.log("ALL TABLES:", JSON.stringify(tables, null, 2));

  for (const t of tables) {
    const cols = await sql`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = ${t.table_name}
      ORDER BY ordinal_position
    `;
    console.log(`\n--- ${t.table_name} ---`);
    console.log(JSON.stringify(cols, null, 2));

    // Check for foreign keys
    const fks = await sql`
      SELECT
        tc.constraint_name,
        kcu.column_name,
        ccu.table_name AS foreign_table_name,
        ccu.column_name AS foreign_column_name
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_name = ${t.table_name}
    `;
    if (fks.length > 0) {
      console.log("Foreign keys:", JSON.stringify(fks, null, 2));
    }
  }

  process.exit(0);
}

checkAllTables();

import dotenv from "dotenv";
import { sql } from "./config/db.js";

dotenv.config();

async function checkSchema() {
  try {
    // Check table columns
    console.log("\n=== USERS TABLE COLUMNS ===");
    const columns = await sql`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = 'users' AND table_schema = 'public'
      ORDER BY ordinal_position;
    `;
    console.table(columns);

    // Check indexes
    console.log("\n=== USERS TABLE INDEXES ===");
    const indexes = await sql`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 'users' AND schemaname = 'public';
    `;
    console.table(indexes);

    // Check constraints
    console.log("\n=== USERS TABLE CONSTRAINTS ===");
    const constraints = await sql`
      SELECT conname, contype, pg_get_constraintdef(oid) as definition
      FROM pg_constraint
      WHERE conrelid = 'public.users'::regclass;
    `;
    console.table(constraints);

  } catch (err) {
    console.error("Error:", err.message);
  }
  process.exit(0);
}

checkSchema();

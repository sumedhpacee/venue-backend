import { sql } from "./src/config/db.js";

async function check() {
  try {
    const venues = await sql`SELECT id, name, city, address, open_time, close_time FROM venues ORDER BY id DESC LIMIT 5`;
    console.log("=== RECENT VENUES IN NEON DB ===");
    console.table(venues);

    const users = await sql`SELECT id, email, display_name, phone, role, created_at FROM users ORDER BY created_at DESC LIMIT 5`;
    console.log("\n=== RECENT USERS IN NEON DB ===");
    console.table(users);
  } catch (err) {
    console.error("DB Check error:", err);
  } process.exit(0);
}

check();

import { venueDb } from "./src/config/db-venue.js";

async function checkRBACSchema() {
  const tables = ['staff_accounts', 'organisations', 'roles', 'permissions', 'role_permissions', 'staff_assignments', 'staff_invites'];
  for (const t of tables) {
    const cols = await venueDb`
      SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_name = ${t}
      ORDER BY ordinal_position
    `;
    console.log(`\n--- ${t} ---`);
    console.log(cols.map(c => `${c.column_name} (${c.data_type}, nullable: ${c.is_nullable})`).join('\n'));
  }
  process.exit(0);
}

checkRBACSchema();

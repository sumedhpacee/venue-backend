import { sql } from "./src/config/db.js";
import fs from "fs";

async function generateSchema() {
  const tablesToInclude = [
    'users',
    'sports',
    'venues',
    'venue_sports',
    'venue_pricing',
    'venue_feedback',
    'bookings',
  ];

  let markdown = "# PACEE-Venue Database Schema\n\n";
  let sqlScript = "-- PACEE-Venue Database Schema\n\n";

  for (const tableName of tablesToInclude) {
    const cols = await sql`
      SELECT column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_name = ${tableName}
      ORDER BY ordinal_position
    `;

    markdown += `## Table: \`${tableName}\`\n\n`;
    markdown += `| Column Name | Data Type | Nullable | Default |\n`;
    markdown += `|---|---|---|---|\n`;

    sqlScript += `CREATE TABLE ${tableName} (\n`;

    const colDefs = [];
    for (const col of cols) {
      markdown += `| \`${col.column_name}\` | \`${col.data_type}\` | ${col.is_nullable} | \`${col.column_default || 'null'}\` |\n`;
      
      let def = `  ${col.column_name} ${col.data_type}`;
      if (col.is_nullable === 'NO') def += ' NOT NULL';
      if (col.column_default) def += ` DEFAULT ${col.column_default}`;
      colDefs.push(def);
    }
    
    markdown += `\n`;
    sqlScript += colDefs.join(",\n") + "\n);\n\n";
  }

  // Add the new venue_staff table
  markdown += `## Table: \`venue_staff\`\n\n`;
  markdown += `| Column Name | Data Type | Nullable | Default |\n`;
  markdown += `|---|---|---|---|\n`;
  markdown += `| \`id\` | \`integer\` | NO | \`nextval('venue_staff_id_seq')\` |\n`;
  markdown += `| \`venue_id\` | \`integer\` | NO | \`null\` |\n`;
  markdown += `| \`name\` | \`text\` | NO | \`null\` |\n`;
  markdown += `| \`role\` | \`text\` | NO | \`null\` |\n`;
  markdown += `| \`phone\` | \`text\` | YES | \`null\` |\n`;
  markdown += `| \`email\` | \`text\` | YES | \`null\` |\n`;
  markdown += `| \`is_active\` | \`boolean\` | YES | \`true\` |\n`;
  markdown += `| \`created_at\` | \`timestamp with time zone\` | YES | \`now()\` |\n`;
  markdown += `| \`updated_at\` | \`timestamp with time zone\` | YES | \`now()\` |\n\n`;

  sqlScript += `CREATE TABLE venue_staff (
  id SERIAL PRIMARY KEY,
  venue_id INTEGER NOT NULL REFERENCES venues(id),
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);\n\n`;

  fs.writeFileSync("DATABASE_SCHEMA.md", markdown);
  fs.writeFileSync("venue_schema.sql", sqlScript);

  console.log("Generated DATABASE_SCHEMA.md and venue_schema.sql");
  process.exit(0);
}

generateSchema();

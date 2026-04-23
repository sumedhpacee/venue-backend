import { sql } from "./src/config/db.js";

async function checkSchema() {
  const usersSchema = await sql`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'users';
  `;
  console.log("USERS TABLE SCHEMA:");
  console.log(usersSchema);
  
  const firebaseUsersSchema = await sql`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'firebase_users';
  `;
  console.log("FIREBASE_USERS TABLE SCHEMA:");
  console.log(firebaseUsersSchema);
  
  process.exit(0);
}

checkSchema();

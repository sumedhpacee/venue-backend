import { sql } from "../config/db.js";

/**
 * Initializes required tables for Authentication.
 * Should be called once during app startup.
 */
export const initAuthTables = async () => {
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS firebase_users (
        id BIGSERIAL PRIMARY KEY,
        firebase_uid TEXT UNIQUE NOT NULL,
        email TEXT,
        display_name TEXT,
        photo_url TEXT,
        first_name TEXT,
        last_name TEXT,
        provider TEXT NOT NULL DEFAULT 'google',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `;
    console.log("Firebase users table initialized successfully.");
  } catch (error) {
    console.error("Error initializing Firebase users table:", error);
    throw error;
  }
};

/**
 * Upserts a Firebase user into the database.
 * Returns the user row along with an `isNewUser` flag.
 *
 * PostgreSQL's `xmax` system column is 0 for a fresh INSERT
 * and non-zero when the row was UPDATEd by the ON CONFLICT clause.
 */
export const upsertFirebaseUser = async (userPayload) => {
  const { uid, email, displayName, photoURL, firstName, lastName, provider = "google" } = userPayload;

  const result = await sql`
    INSERT INTO firebase_users (
      firebase_uid,
      email,
      display_name,
      photo_url,
      first_name,
      last_name,
      provider
    )
    VALUES (
      ${uid},
      ${email || null},
      ${displayName || null},
      ${photoURL || null},
      ${firstName || null},
      ${lastName || null},
      ${provider}
    )
    ON CONFLICT (firebase_uid)
    DO UPDATE SET
      email = EXCLUDED.email,
      display_name = EXCLUDED.display_name,
      photo_url = EXCLUDED.photo_url,
      first_name = EXCLUDED.first_name,
      last_name = EXCLUDED.last_name,
      provider = EXCLUDED.provider,
      updated_at = NOW()
    RETURNING id, firebase_uid, email, display_name, photo_url, first_name, last_name, provider, (xmax = 0) AS is_new_user;
  `;

  const row = result[0];
  return {
    ...row,
    isNewUser: row.is_new_user,
  };
};

import { sql } from "../config/db.js";

/**
 * Upserts a user into the unified `users` table.
 * Uses firebase_uid as the conflict key.
 * Returns the user row + isNewUser flag (via PostgreSQL xmax trick).
 */
export const upsertUser = async ({
  firebaseUid,
  email,
  phone,
  displayName,
  photoURL,
  provider = "email",
  emailVerified = false,
}) => {
  const result = await sql`
    INSERT INTO users (firebase_uid, email, phone, display_name, photo_url, provider, email_verified, updated_at)
    VALUES (${firebaseUid}, ${email || null}, ${phone || null}, ${displayName || null}, ${photoURL || null}, ${provider}, ${emailVerified}, NOW())
    ON CONFLICT (firebase_uid)
    DO UPDATE SET
      email = COALESCE(EXCLUDED.email, users.email),
      display_name = COALESCE(EXCLUDED.display_name, users.display_name),
      photo_url = COALESCE(EXCLUDED.photo_url, users.photo_url),
      provider = CASE WHEN users.provider = 'unknown' THEN EXCLUDED.provider ELSE users.provider END,
      -- Verification is monotonic: once Firebase confirms an email, never flip it back.
      email_verified = users.email_verified OR EXCLUDED.email_verified,
      updated_at = NOW()
    RETURNING *, (xmax = 0) AS is_new_user;
  `;

  const row = result[0];
  return { ...row, isNewUser: row.is_new_user };
};

/**
 * Look up a user's email by their phone number.
 * Used for phone+password login flow.
 */
export const lookupEmailByPhone = async (phone) => {
  const result = await sql`
    SELECT email, provider, firebase_uid FROM users WHERE phone = ${phone} LIMIT 1;
  `;
  return result[0] || null;
};

/**
 * Check if a phone number already exists in the DB.
 */
export const checkPhoneExists = async (phone, excludeFirebaseUid = null) => {
  if (excludeFirebaseUid) {
    const result = await sql`
      SELECT id FROM users WHERE phone = ${phone} AND firebase_uid != ${excludeFirebaseUid} LIMIT 1;
    `;
    return result.length > 0;
  }
  const result = await sql`
    SELECT id FROM users WHERE phone = ${phone} LIMIT 1;
  `;
  return result.length > 0;
};

/**
 * Update the user's phone number.
 * Only ever called after a successful Firebase OTP verification, so the number
 * is confirmed — mark phone_verified = true.
 */
export const updateUserPhone = async (firebaseUid, phone) => {
  await sql`
    UPDATE users
    SET phone = ${phone}, phone_verified = true, updated_at = NOW()
    WHERE firebase_uid = ${firebaseUid};
  `;
};

/**
 * Save onboarding progress (step number: 0=not started, 1-8=in progress, 9=complete).
 */
export const updateOnboardingStep = async (firebaseUid, step) => {
  await sql`
    UPDATE users SET onboarding_step = ${step}, updated_at = NOW() WHERE firebase_uid = ${firebaseUid};
  `;
};

/**
 * Get user by firebase_uid. Excludes soft-deleted accounts (Phase P12) —
 * a deleted account must never be usable as an active PACEE account again.
 */
export const getUserByFirebaseUid = async (firebaseUid) => {
  const result = await sql`
    SELECT * FROM users WHERE firebase_uid = ${firebaseUid} AND deleted_at IS NULL LIMIT 1;
  `;
  return result[0] || null;
};

/**
 * Get the UUID `id` from users table by firebase_uid.
 * Used for FK-based inserts into profiles, user_sports, etc. — and by
 * requireAuth for every authenticated request, so excluding soft-deleted
 * accounts (Phase P12) here is what actually blocks a deleted account from
 * continuing to authenticate, not just a UI-level restriction.
 */
export const getUserIdByFirebaseUid = async (firebaseUid) => {
  const result = await sql`
    SELECT id FROM users WHERE firebase_uid = ${firebaseUid} AND deleted_at IS NULL LIMIT 1;
  `;
  return result[0]?.id || null;
};

/** Raw lookup, INCLUDING soft-deleted accounts — used only to detect the ACCOUNT_DELETED case in syncUser. */
export const getAnyUserByFirebaseUid = async (firebaseUid) => {
  const result = await sql`
    SELECT id, deleted_at FROM users WHERE firebase_uid = ${firebaseUid} LIMIT 1;
  `;
  return result[0] || null;
};

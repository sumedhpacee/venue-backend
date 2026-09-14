import { sql } from "../config/db.js";
import { toPublicProfile } from "../utils/profilePresenter.js";

/**
 * Get full profile for a user by their users.id (UUID).
 * Joins users + profiles + user_sports + sports tables.
 * Returns a unified profile object.
 */
export const getFullProfile = async (userId) => {
  // Get user + profile data in one query
  const userRows = await sql`
    SELECT
      u.id AS user_id,
      u.firebase_uid,
      u.email,
      u.phone,
      u.display_name,
      u.photo_url,
      u.provider,
      u.onboarding_step,
      u.email_verified,
      u.phone_verified,
      u.role,
      p.first_name,
      p.last_name,
      p.age,
      p.gender,
      p.city,
      p.bio,
      p.skill_level,
      p.photo_url AS profile_photo_url,
      p.latitude,
      p.longitude,
      p.consent_given,
      p.consent_given_at
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE u.id = ${userId}
    LIMIT 1;
  `;

  if (userRows.length === 0) return null;

  const row = userRows[0];

  // Get sports for this user
  const sportsRows = await sql`
    SELECT s.name
    FROM user_sports us
    JOIN sports s ON s.id = us.sport_id
    WHERE us.user_id = ${userId}
    ORDER BY s.name;
  `;

  const sports = sportsRows.map((r) => r.name);

  return {
    id: row.user_id,
    firebaseUid: row.firebase_uid,
    email: row.email,
    phone: row.phone,
    displayName: row.display_name,
    photoURL: row.photo_url,
    provider: row.provider,
    onboardingStep: row.onboarding_step,
    emailVerified: row.email_verified,
    phoneVerified: row.phone_verified,
    role: row.role || "user",
    firstName: row.first_name || "",
    lastName: row.last_name || "",
    age: row.age || null,
    gender: row.gender || "",
    city: row.city || "",
    bio: row.bio || "",
    skillLevel: row.skill_level || "",
    profilePhotoUrl: row.profile_photo_url || null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    consentGiven: row.consent_given || false,
    consentGivenAt: row.consent_given_at || null,
    sports,
  };
};

/**
 * Update profile fields for a user.
 * Accepts a partial object and updates only provided fields.
 */
export const updateProfileFields = async (userId, fields) => {
  const { firstName, lastName, age, gender, city, bio, skillLevel, sports, latitude, longitude } =
    fields;

  // Update profiles table
  if (
    firstName !== undefined ||
    lastName !== undefined ||
    age !== undefined ||
    gender !== undefined ||
    city !== undefined ||
    bio !== undefined ||
    skillLevel !== undefined ||
    latitude !== undefined ||
    longitude !== undefined
  ) {
    await sql`
      INSERT INTO profiles (user_id, first_name, last_name, age, gender, city, bio, skill_level, latitude, longitude)
      VALUES (
        ${userId},
        ${firstName ?? null},
        ${lastName ?? null},
        ${age ?? null},
        ${gender ?? null},
        ${city ?? null},
        ${bio ?? null},
        ${skillLevel ?? null},
        ${latitude ?? null},
        ${longitude ?? null}
      )
      ON CONFLICT (user_id)
      DO UPDATE SET
        first_name  = COALESCE(${firstName ?? null},  profiles.first_name),
        last_name   = COALESCE(${lastName ?? null},   profiles.last_name),
        age         = COALESCE(${age ?? null},         profiles.age),
        gender      = COALESCE(${gender ?? null},      profiles.gender),
        city        = COALESCE(${city ?? null},        profiles.city),
        bio         = COALESCE(${bio ?? null},         profiles.bio),
        skill_level = COALESCE(${skillLevel ?? null},  profiles.skill_level),
        latitude    = COALESCE(${latitude ?? null},    profiles.latitude),
        longitude   = COALESCE(${longitude ?? null},   profiles.longitude),
        updated_at  = NOW();
    `;
  }

  // Update sports if provided
  if (Array.isArray(sports)) {
    await sql`DELETE FROM user_sports WHERE user_id = ${userId}`;

    for (const sportName of sports) {
      const result = await sql`SELECT id FROM sports WHERE name = ${sportName}`;
      if (result.length > 0) {
        await sql`
          INSERT INTO user_sports (user_id, sport_id)
          VALUES (${userId}, ${result[0].id})
          ON CONFLICT DO NOTHING;
        `;
      }
    }
  }

  // Return updated full profile
  return getFullProfile(userId);
};

/**
 * Get a public-safe profile for any user by their users.id (UUID).
 * Returns only fields safe to show to other users. null if not found.
 */
export const getPublicProfile = async (userId) => {
  const userRows = await sql`
    SELECT
      u.id AS user_id,
      u.display_name,
      u.photo_url,
      p.first_name,
      p.last_name,
      p.age,
      p.city,
      p.bio,
      p.skill_level,
      p.reliability_score,
      p.respect_score,
      p.matches_played
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE u.id = ${userId}
    LIMIT 1;
  `;

  if (userRows.length === 0) return null;

  const sportsRows = await sql`
    SELECT s.name
    FROM user_sports us
    JOIN sports s ON s.id = us.sport_id
    WHERE us.user_id = ${userId}
    ORDER BY s.name;
  `;

  return toPublicProfile(userRows[0], sportsRows);
};

export const getProfilePhotoUrl = async (userId) => {
  const rows = await sql`
    SELECT photo_url FROM profiles WHERE user_id = ${userId}
  `;
  return rows[0]?.photo_url ?? null;
};

/**
 * Read-only fetch of a user's persisted reliability_score. The score itself
 * is computed/written by matches.service.js's recordMatchAttendance (see
 * buildReliabilityRecalcQuery) — this is just the read side, for
 * GET /profile/me/stats. 0 if no profiles row exists yet (matches the
 * write side's own 0-when-no-attendance default).
 */
export const getReliabilityScore = async (userId) => {
  const rows = await sql`
    SELECT reliability_score FROM profiles WHERE user_id = ${userId}
  `;
  return Number(rows[0]?.reliability_score ?? 0);
};

export const updateProfilePhotoUrl = async (userId, photoUrl) => {
  await sql`
    INSERT INTO profiles (user_id, photo_url)
    VALUES (${userId}, ${photoUrl})
    ON CONFLICT (user_id)
    DO UPDATE SET
      photo_url  = ${photoUrl},
      updated_at = NOW()
  `;
  return photoUrl;
};

export const removeProfilePhotoUrl = async (userId) => {
  const rows = await sql`
    SELECT photo_url FROM profiles WHERE user_id = ${userId}
  `;
  const oldPhotoUrl = rows[0]?.photo_url ?? null;

  await sql`
    UPDATE profiles SET photo_url = NULL, updated_at = NOW()
    WHERE user_id = ${userId}
  `;

  return oldPhotoUrl;
};

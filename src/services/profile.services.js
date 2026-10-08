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
      p.travel_radius_km,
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
    // NUMERIC columns come back as strings from the pg driver — explicitly
    // cast to a real number here (matching getReliabilityScore's own cast)
    // rather than leaking a string type to API consumers.
    travelRadiusKm: row.travel_radius_km != null ? Number(row.travel_radius_km) : null,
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
  const {
    firstName,
    lastName,
    age,
    gender,
    city,
    bio,
    skillLevel,
    sports,
    latitude,
    longitude,
    travelRadiusKm,
  } = fields;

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
    longitude !== undefined ||
    travelRadiusKm !== undefined
  ) {
    await sql`
      INSERT INTO profiles (user_id, first_name, last_name, age, gender, city, bio, skill_level, latitude, longitude, travel_radius_km)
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
        ${longitude ?? null},
        ${travelRadiusKm ?? null}
      )
      ON CONFLICT (user_id)
      DO UPDATE SET
        first_name       = COALESCE(${firstName ?? null},       profiles.first_name),
        last_name        = COALESCE(${lastName ?? null},        profiles.last_name),
        age              = COALESCE(${age ?? null},              profiles.age),
        gender           = COALESCE(${gender ?? null},           profiles.gender),
        city             = COALESCE(${city ?? null},             profiles.city),
        bio              = COALESCE(${bio ?? null},              profiles.bio),
        skill_level      = COALESCE(${skillLevel ?? null},       profiles.skill_level),
        latitude         = COALESCE(${latitude ?? null},         profiles.latitude),
        longitude        = COALESCE(${longitude ?? null},        profiles.longitude),
        travel_radius_km = COALESCE(${travelRadiusKm ?? null},   profiles.travel_radius_km),
        updated_at       = NOW();
    `;
  }

  // Update sports if provided
  if (Array.isArray(sports)) {
    await replaceUserSports(userId, sports);
  }

  // Return updated full profile
  return getFullProfile(userId);
};

/**
 * Replace a user's sport memberships (user_sports) with the given list of
 * sport names, atomically. Unknown sport names are silently skipped — same
 * pre-existing behavior as before Phase 6D-5, not changed here. Any sport
 * REMOVED from the user's list also has its profile_sport_skills row
 * deleted in the SAME transaction, so a removed sport never leaves a stale
 * skill rating behind (Phase 6D-5 requirement — see profile_sport_skills'
 * "may only exist for a sport in user_sports" invariant below).
 *
 * Shared by both places sport membership is written: updateProfileFields
 * above (PUT /profile/me, Edit Profile) and updateSports in
 * profile.controller.js (POST /profile/sports, onboarding) — previously
 * each had its own separate, non-transactional delete+reinsert loop with no
 * cleanup; consolidating them here is what makes the cleanup atomic in both
 * flows without duplicating the transaction logic twice.
 */
export const replaceUserSports = async (userId, sportNames) => {
  const currentRows = await sql`SELECT sport_id FROM user_sports WHERE user_id = ${userId}`;
  const currentSportIds = currentRows.map((r) => r.sport_id);

  const targetSportIds = [];
  for (const sportName of sportNames) {
    const result = await sql`SELECT id FROM sports WHERE name = ${sportName}`;
    if (result.length > 0) targetSportIds.push(result[0].id);
  }

  const removedSportIds = currentSportIds.filter((id) => !targetSportIds.includes(id));

  const queries = [
    sql`DELETE FROM user_sports WHERE user_id = ${userId}`,
    ...targetSportIds.map(
      (sportId) => sql`
        INSERT INTO user_sports (user_id, sport_id)
        VALUES (${userId}, ${sportId})
        ON CONFLICT DO NOTHING
      `,
    ),
    ...removedSportIds.map(
      (sportId) => sql`
        DELETE FROM profile_sport_skills WHERE user_id = ${userId} AND sport_id = ${sportId}
      `,
    ),
  ];
  await sql.transaction(queries);
};

/**
 * Get a public-safe profile for any user by their users.id (UUID).
 * Returns only fields safe to show to other users. null if not found.
 *
 * `options.contextSportId` (Phase P11.2 — Play Call) — when supplied,
 * additionally looks up and returns that ONE sport's skill rating
 * (contextSportSkill). The full profile_sport_skills list stays private;
 * this is the only sanctioned way a single per-sport rating is ever
 * surfaced outside the owner's own "me" endpoints. Omitting it (every
 * existing call site) keeps prior behavior byte-for-byte unchanged.
 */
export const getPublicProfile = async (userId, options = {}) => {
  const { contextSportId = null } = options;

  const userRows = await sql`
    SELECT
      u.id AS user_id,
      u.display_name,
      u.photo_url,
      u.email_verified,
      u.phone_verified,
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

  let contextSportSkill = null;
  if (contextSportId) {
    const skillRows = await sql`
      SELECT s.name, pss.skill_level
      FROM profile_sport_skills pss
      JOIN sports s ON s.id = pss.sport_id
      WHERE pss.user_id = ${userId} AND pss.sport_id = ${contextSportId}
      LIMIT 1
    `;
    if (skillRows.length > 0) {
      contextSportSkill = { sportName: skillRows[0].name, skillLevel: skillRows[0].skill_level };
    }
  }

  return toPublicProfile(userRows[0], sportsRows, contextSportSkill);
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

// ─── Profile Gallery ─────────────────────────────────────────────────────
// Fully separate from the single avatar above (profiles.photo_url) — its
// own table (profile_photos), never touches profiles.photo_url or its
// functions. No maximum-photo-count — explicit product decision, Phase 6C.

/**
 * A user's gallery photos, ordered for display.
 */
export const getProfilePhotos = async (userId) => {
  const rows = await sql`
    SELECT id, photo_url, position
    FROM profile_photos
    WHERE user_id = ${userId}
    ORDER BY position ASC
  `;
  return rows.map((r) => ({ id: r.id, photoUrl: r.photo_url, position: r.position }));
};

/**
 * Persist already-uploaded gallery photos (the controller does the actual
 * Cloudinary upload — see uploadGalleryPhotos in profile.controller.js —
 * and passes the resulting {photoUrl, publicId} pairs here). Appended
 * after the user's current maximum position, in submission order.
 *
 * One INSERT per upload via sql.transaction (same pattern as
 * matches.service.js's recordMatchAttendance/reliability recalc) rather
 * than a single multi-row statement — avoids relying on multi-array
 * unnest()/WITH ORDINALITY syntax that isn't used or proven anywhere else
 * in this codebase.
 */
export const addProfilePhotos = async (userId, uploads) => {
  if (!Array.isArray(uploads) || uploads.length === 0) return [];

  const posRows = await sql`
    SELECT COALESCE(MAX(position), -1) AS max_position
    FROM profile_photos WHERE user_id = ${userId}
  `;
  const startPosition = Number(posRows[0].max_position) + 1;

  const queries = uploads.map(
    (upload, i) => sql`
      INSERT INTO profile_photos (user_id, photo_url, public_id, position)
      VALUES (${userId}, ${upload.photoUrl}, ${upload.publicId}, ${startPosition + i})
      RETURNING id, photo_url, position
    `,
  );

  const results = await sql.transaction(queries);
  return results.flat().map((r) => ({ id: r.id, photoUrl: r.photo_url, position: r.position }));
};

/**
 * Delete a gallery photo — ownership-scoped (WHERE id = photoId AND
 * user_id = userId), matching the same "not found or not yours" shape used
 * elsewhere in this codebase (no separate 403). Returns the deleted row's
 * public_id (for the caller to best-effort destroy in Cloudinary), or null
 * if no matching row existed for this user.
 */
export const deleteProfilePhoto = async (userId, photoId) => {
  const rows = await sql`
    DELETE FROM profile_photos
    WHERE id = ${photoId} AND user_id = ${userId}
    RETURNING public_id
  `;
  return rows[0]?.public_id ?? null;
};

/**
 * Reorder a user's gallery photos. `orderedIds` must be exactly the user's
 * complete current photo id set, each exactly once — validated BEFORE any
 * write (same validate-then-transact shape as matches.service.js's
 * recordMatchAttendance):
 *   - EMPTY_ORDER: orderedIds is empty/not an array
 *   - DUPLICATE_IDS: the same id appears more than once
 *   - FOREIGN_ID: an id that isn't one of this user's own photos
 *   - INCOMPLETE_SET: fewer ids than the user actually has (and none
 *     foreign, per the FOREIGN_ID check above, so this specifically means
 *     "missing", not "extra")
 * Returns the reordered photo list on success.
 */
export const reorderProfilePhotos = async (userId, orderedIds) => {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error("EMPTY_ORDER");
  }

  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new Error("DUPLICATE_IDS");
  }

  const ownedRows = await sql`SELECT id FROM profile_photos WHERE user_id = ${userId}`;
  const ownedIds = new Set(ownedRows.map((r) => r.id));

  for (const id of orderedIds) {
    if (!ownedIds.has(id)) throw new Error("FOREIGN_ID");
  }
  if (orderedIds.length !== ownedIds.size) {
    throw new Error("INCOMPLETE_SET");
  }

  const queries = orderedIds.map(
    (id, index) => sql`
      UPDATE profile_photos SET position = ${index}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${userId}
    `,
  );
  await sql.transaction(queries);

  return getProfilePhotos(userId);
};

// ─── Profile Preferred Playing Areas ─────────────────────────────────────
// Independent of profiles.latitude/longitude (the single "home point" —
// see discover.service.js) — its own table (profile_playing_areas), never
// reads or writes that column pair. No maximum-area-count — explicit
// product decision, Phase 6D-1. Input validation (name/lat/lng shape) is
// the controller's job, matching this codebase's existing split (e.g.
// matches.controller.js validates enums before calling its service) — the
// functions below assume already-validated input; the DB CHECK constraints
// on latitude/longitude are a defense-in-depth backstop, not the primary
// enforcement.

const formatPlayingArea = (r) => ({
  id: r.id,
  name: r.name,
  latitude: Number(r.latitude),
  longitude: Number(r.longitude),
  position: r.position,
});

/**
 * A user's preferred playing areas, ordered for display.
 */
export const getProfilePlayingAreas = async (userId) => {
  const rows = await sql`
    SELECT id, name, latitude, longitude, position
    FROM profile_playing_areas
    WHERE user_id = ${userId}
    ORDER BY position ASC
  `;
  return rows.map(formatPlayingArea);
};

/**
 * Add one preferred playing area, appended after the user's current
 * maximum position (0 if they have none yet).
 */
export const addProfilePlayingArea = async (userId, { name, latitude, longitude }) => {
  const posRows = await sql`
    SELECT COALESCE(MAX(position), -1) AS max_position
    FROM profile_playing_areas WHERE user_id = ${userId}
  `;
  const nextPosition = Number(posRows[0].max_position) + 1;

  const rows = await sql`
    INSERT INTO profile_playing_areas (user_id, name, latitude, longitude, position)
    VALUES (${userId}, ${name}, ${latitude}, ${longitude}, ${nextPosition})
    RETURNING id, name, latitude, longitude, position
  `;
  return formatPlayingArea(rows[0]);
};

/**
 * Update one of the user's playing areas — ownership-scoped, partial
 * update (only provided fields change), same COALESCE convention as
 * updateProfileFields above. Returns the updated row, or null if no
 * matching area exists for this user (not found or not theirs — no
 * separate 403, same shape as the gallery).
 */
export const updateProfilePlayingArea = async (userId, areaId, { name, latitude, longitude }) => {
  const rows = await sql`
    UPDATE profile_playing_areas SET
      name       = COALESCE(${name ?? null}, name),
      latitude   = COALESCE(${latitude ?? null}, latitude),
      longitude  = COALESCE(${longitude ?? null}, longitude),
      updated_at = NOW()
    WHERE id = ${areaId} AND user_id = ${userId}
    RETURNING id, name, latitude, longitude, position
  `;
  return rows[0] ? formatPlayingArea(rows[0]) : null;
};

/**
 * Delete a playing area — ownership-scoped. On success, renormalizes the
 * user's REMAINING areas' positions to stay contiguous starting at 0 (so a
 * delete never leaves a gap, e.g. positions [0,1,2] -> delete index 1 ->
 * [0,1] instead of [0,2]) — both steps run in one sql.transaction so the
 * delete and the renumbering are atomic. Returns true if a row was deleted,
 * false if no matching area existed for this user.
 */
export const deleteProfilePlayingArea = async (userId, areaId) => {
  const existing = await sql`
    SELECT id FROM profile_playing_areas WHERE id = ${areaId} AND user_id = ${userId}
  `;
  if (existing.length === 0) return false;

  const remaining = await sql`
    SELECT id FROM profile_playing_areas
    WHERE user_id = ${userId} AND id != ${areaId}
    ORDER BY position ASC
  `;

  const queries = [
    sql`DELETE FROM profile_playing_areas WHERE id = ${areaId} AND user_id = ${userId}`,
    ...remaining.map(
      (r, index) => sql`
        UPDATE profile_playing_areas SET position = ${index}, updated_at = NOW()
        WHERE id = ${r.id} AND user_id = ${userId}
      `,
    ),
  ];
  await sql.transaction(queries);

  return true;
};

/**
 * Reorder a user's playing areas. `orderedIds` must be exactly the user's
 * complete current area id set, each exactly once — validated BEFORE any
 * write, identical shape to reorderProfilePhotos:
 *   - EMPTY_ORDER / DUPLICATE_IDS / FOREIGN_ID / INCOMPLETE_SET
 * Returns the reordered area list on success.
 */
export const reorderProfilePlayingAreas = async (userId, orderedIds) => {
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new Error("EMPTY_ORDER");
  }

  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new Error("DUPLICATE_IDS");
  }

  const ownedRows = await sql`SELECT id FROM profile_playing_areas WHERE user_id = ${userId}`;
  const ownedIds = new Set(ownedRows.map((r) => r.id));

  for (const id of orderedIds) {
    if (!ownedIds.has(id)) throw new Error("FOREIGN_ID");
  }
  if (orderedIds.length !== ownedIds.size) {
    throw new Error("INCOMPLETE_SET");
  }

  const queries = orderedIds.map(
    (id, index) => sql`
      UPDATE profile_playing_areas SET position = ${index}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${userId}
    `,
  );
  await sql.transaction(queries);

  return getProfilePlayingAreas(userId);
};

// ─── Profile Weekly Availability ─────────────────────────────────────────
// Recurring, preference-only data — never read by Discover or match
// filtering/visibility (nothing in this project does that as of this
// phase). Independent of profiles.latitude/longitude, travel_radius_km,
// and profile_playing_areas — its own table, no cross-references. No
// reorder function: availability windows have a natural sort key
// (day + time), not a user-chosen display order like photos/areas.

const EXCLUSION_VIOLATION = "23P01";
const CHECK_VIOLATION = "23514";

const formatAvailabilityWindow = (r) => ({
  id: r.id,
  dayOfWeek: r.day_of_week,
  startTime: r.start_time,
  endTime: r.end_time,
});

/**
 * A user's weekly availability windows, ordered for display
 * (day_of_week ASC, start_time ASC — matches the table's own index order).
 */
export const getProfileAvailability = async (userId) => {
  const rows = await sql`
    SELECT id, day_of_week, start_time, end_time
    FROM profile_availability
    WHERE user_id = ${userId}
    ORDER BY day_of_week ASC, start_time ASC
  `;
  return rows.map(formatAvailabilityWindow);
};

/**
 * Add one availability window. Controller-level validation (day range,
 * start < end, no overnight) is the primary gate — the DB's own CHECK
 * constraints back that up independently. Overlap with an existing window
 * for the same user+day is caught here via the table's GiST exclusion
 * constraint (23P01) and re-thrown as a clean OVERLAP error, never a raw
 * Postgres exclusion-violation message.
 */
export const addProfileAvailabilityWindow = async (userId, { dayOfWeek, startTime, endTime }) => {
  try {
    const rows = await sql`
      INSERT INTO profile_availability (user_id, day_of_week, start_time, end_time)
      VALUES (${userId}, ${dayOfWeek}, ${startTime}, ${endTime})
      RETURNING id, day_of_week, start_time, end_time
    `;
    return formatAvailabilityWindow(rows[0]);
  } catch (err) {
    if (err.code === EXCLUSION_VIOLATION) throw new Error("OVERLAP", { cause: err });
    throw err;
  }
};

/**
 * Update one of the user's availability windows — ownership-scoped,
 * partial update (only provided fields change), same COALESCE convention
 * as updateProfilePlayingArea. Returns the updated row, or null if no
 * matching window exists for this user (not found or not theirs — no
 * separate 403).
 *
 * A single UPDATE statement is already atomic — it either fully applies or
 * nothing changes, so a failed update never partially modifies the row.
 * Two independent DB-level failure modes are translated into clean errors
 * rather than leaking raw Postgres text:
 *   - OVERLAP: the resulting window overlaps another one for the same
 *     user+day (GiST exclusion constraint, 23P01).
 *   - INVALID_TIME_RANGE: the resulting end_time is not after start_time
 *     (CHECK constraint, 23514) — relevant specifically for a partial
 *     update that only supplies one of startTime/endTime, where the
 *     controller can't validate the pair against the OTHER (unsupplied,
 *     currently-stored) value without a DB read; the DB CHECK is the
 *     correct place to catch that combination.
 */
export const updateProfileAvailabilityWindow = async (
  userId,
  windowId,
  { dayOfWeek, startTime, endTime },
) => {
  try {
    const rows = await sql`
      UPDATE profile_availability SET
        day_of_week = COALESCE(${dayOfWeek ?? null}, day_of_week),
        start_time  = COALESCE(${startTime ?? null}, start_time),
        end_time    = COALESCE(${endTime ?? null}, end_time),
        updated_at  = NOW()
      WHERE id = ${windowId} AND user_id = ${userId}
      RETURNING id, day_of_week, start_time, end_time
    `;
    return rows[0] ? formatAvailabilityWindow(rows[0]) : null;
  } catch (err) {
    if (err.code === EXCLUSION_VIOLATION) throw new Error("OVERLAP", { cause: err });
    if (err.code === CHECK_VIOLATION) throw new Error("INVALID_TIME_RANGE", { cause: err });
    throw err;
  }
};

/**
 * Delete an availability window — ownership-scoped. Returns true if a row
 * was deleted, false if no matching window existed for this user. No
 * position renormalization needed (unlike photos/playing-areas) — there's
 * no position column here at all.
 */
export const deleteProfileAvailabilityWindow = async (userId, windowId) => {
  const rows = await sql`
    DELETE FROM profile_availability
    WHERE id = ${windowId} AND user_id = ${userId}
    RETURNING id
  `;
  return rows.length > 0;
};

// ─── Profile Sport-Specific Skills ───────────────────────────────────────
// One skill rating per (user, sport) — independent of profiles.skill_level
// (the existing global/fallback value; still read as-is by Discover,
// Matches, and Chat — untouched by this feature) and of user_sports (pure
// membership; carries no skill value of its own, still written/cleaned up
// via replaceUserSports above). A row here may only exist for a sport the
// user already has in user_sports (SPORT_NOT_SELECTED below).

const formatSportSkill = (r) => ({
  sportId: r.sport_id,
  sportName: r.name,
  skillLevel: r.skill_level,
});

/**
 * A user's sport-specific skills, ordered by sport name for deterministic
 * display. Empty array when the user has no sport-specific skills saved.
 */
export const getProfileSportSkills = async (userId) => {
  const rows = await sql`
    SELECT pss.sport_id, s.name, pss.skill_level
    FROM profile_sport_skills pss
    JOIN sports s ON s.id = pss.sport_id
    WHERE pss.user_id = ${userId}
    ORDER BY s.name ASC
  `;
  return rows.map(formatSportSkill);
};

/**
 * Upsert one sport's skill level. Validates the sport-membership
 * precondition itself (rather than leaving it to the controller) since it
 * requires a DB read the controller has no other reason to perform:
 *   - SPORT_NOT_FOUND: sportId doesn't exist in the sports table at all.
 *   - SPORT_NOT_SELECTED: the sport exists, but this user doesn't have it
 *     in user_sports — a skill may only be rated for a sport already
 *     selected via the existing Sports mechanism.
 * The UNIQUE(user_id, sport_id) constraint (migration 031) is the final
 * duplicate-prevention backstop behind the ON CONFLICT upsert below.
 */
export const upsertProfileSportSkill = async (userId, sportId, skillLevel) => {
  const sportRows = await sql`SELECT id, name FROM sports WHERE id = ${sportId}`;
  if (sportRows.length === 0) throw new Error("SPORT_NOT_FOUND");

  const membershipRows = await sql`
    SELECT 1 FROM user_sports WHERE user_id = ${userId} AND sport_id = ${sportId}
  `;
  if (membershipRows.length === 0) throw new Error("SPORT_NOT_SELECTED");

  await sql`
    INSERT INTO profile_sport_skills (user_id, sport_id, skill_level)
    VALUES (${userId}, ${sportId}, ${skillLevel})
    ON CONFLICT (user_id, sport_id)
    DO UPDATE SET skill_level = ${skillLevel}, updated_at = NOW()
  `;

  return { sportId, sportName: sportRows[0].name, skillLevel };
};

/**
 * Delete one sport's skill rating — ownership-scoped. Only removes the
 * profile_sport_skills row; never touches user_sports (removing a sport
 * from a user's Sports list entirely is replaceUserSports's job, not
 * this). Returns true if a row was deleted, false if no matching skill
 * existed for this user (not found or not theirs — no separate 403, same
 * shape as every other per-user child resource in this file).
 */
export const deleteProfileSportSkill = async (userId, sportId) => {
  const rows = await sql`
    DELETE FROM profile_sport_skills
    WHERE user_id = ${userId} AND sport_id = ${sportId}
    RETURNING id
  `;
  return rows.length > 0;
};

// ─── Account deletion (Phase P12) ──────────────────────────────────────
//
// Soft-delete only — see migration 037_account_deletion.sql's own header
// for the full reasoning. In one transaction:
//   1. Resolve any PENDING Play Calls involving this user (same
//      direction-aware semantics already proven by blocks.service.js's
//      createBlock — an outgoing pending call becomes withdrawn, an
//      incoming one becomes declined), so nothing is left dangling for
//      the other party.
//   2. Delete the genuinely private, zero-reference-value-to-anyone-else
//      preference tables outright: profile_photos, profile_playing_areas,
//      profile_availability, profile_sport_skills, user_sports, and the
//      profiles row itself (1:1 with users, fully private).
//   3. De-identify the users row (email/phone/display_name/photo_url)
//      and set deleted_at.
// Deliberately NOT touched: match_join_requests, match_attendance,
// match_mvp_awards, notifications, chat messages/conversations, play_calls
// history, connection_requests/player_swipes/player_connections,
// competitive rating history, user_blocks, user_reports — all of these
// are relationship/history records other users still legitimately need
// to see correctly; several are ON DELETE RESTRICT specifically to
// prevent this kind of erasure (see those migrations' own comments).
//
// Known limitation (documented, not silently glossed over): any
// Cloudinary-hosted images referenced by the deleted profile_photos rows
// are NOT purged from Cloudinary by this function — only the DB rows are
// removed. A future phase should extend this to also call
// destroyCloudinaryPublicIds for the deleted rows' public ids.
export const deleteMyAccount = async (userId) => {
  const userRows =
    await sql`SELECT firebase_uid FROM users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1`;
  const user = userRows[0];
  if (!user) throw new Error("USER_NOT_FOUND");

  await sql.transaction([
    sql`
      UPDATE play_calls
      SET status = 'withdrawn', withdrawn_at = NOW(), updated_at = NOW()
      WHERE sender_id = ${userId} AND status = 'pending'
    `,
    sql`
      UPDATE play_calls
      SET status = 'declined', declined_at = NOW(), updated_at = NOW()
      WHERE recipient_id = ${userId} AND status = 'pending'
    `,
    sql`DELETE FROM profile_photos WHERE user_id = ${userId}`,
    sql`DELETE FROM profile_playing_areas WHERE user_id = ${userId}`,
    sql`DELETE FROM profile_availability WHERE user_id = ${userId}`,
    sql`DELETE FROM profile_sport_skills WHERE user_id = ${userId}`,
    sql`DELETE FROM user_sports WHERE user_id = ${userId}`,
    sql`DELETE FROM profiles WHERE user_id = ${userId}`,
    sql`
      UPDATE users
      SET email = NULL,
          phone = NULL,
          display_name = 'Deleted User',
          photo_url = NULL,
          deleted_at = NOW(),
          updated_at = NOW()
      WHERE id = ${userId}
    `,
  ]);

  return { firebaseUid: user.firebase_uid };
};

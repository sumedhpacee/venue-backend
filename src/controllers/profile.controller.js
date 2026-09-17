import { sql } from "../config/db.js";
import {
  getFullProfile,
  updateProfileFields,
  getPublicProfile,
  getProfilePhotoUrl,
  updateProfilePhotoUrl,
  removeProfilePhotoUrl,
  getReliabilityScore,
  getProfilePhotos,
  addProfilePhotos,
  deleteProfilePhoto as deleteProfilePhotoService,
  reorderProfilePhotos,
  getProfilePlayingAreas,
  addProfilePlayingArea,
  updateProfilePlayingArea,
  deleteProfilePlayingArea,
  reorderProfilePlayingAreas,
  getProfileAvailability,
  addProfileAvailabilityWindow,
  updateProfileAvailabilityWindow,
  deleteProfileAvailabilityWindow,
  replaceUserSports,
  getProfileSportSkills,
  upsertProfileSportSkill,
  deleteProfileSportSkill,
  deleteMyAccount as deleteMyAccountService,
} from "../services/profile.services.js";
import { deleteFirebaseUser } from "../config/firebase-admin.js";
import {
  getMatchesPlayedCount,
  getUpcomingMatchesForUser,
  getRecentMatchesForUser,
  getMvpCount,
} from "../services/matches.service.js";
import { getMyGroups } from "../services/groups.service.js";
import { getMyCompetitiveRatings } from "../services/competitiveRating.service.js";
import cloudinary from "../config/cloudinary.js";
import {
  uploadBufferToCloudinaryWithPublicId,
  destroyCloudinaryPublicIds,
} from "../utils/cloudinary.js";
import { parseTimeToMinutes } from "../utils/matchDuration.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

/**
 * GET /profile/me
 * Returns the full profile for the authenticated user.
 * Joins users + profiles + user_sports + sports.
 */
export const getMyProfile = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    const profile = await getFullProfile(userId);

    if (!profile) {
      return res.status(404).json({ error: "Profile not found." });
    }

    return res.json({ profile });
  } catch (err) {
    return sendUnexpectedError(res, "Get profile error", err, "Failed to fetch profile");
  }
};

/**
 * GET /profile/me/stats
 * Real, derived Profile-screen statistics — matches played, groups count,
 * reliability score (persisted profiles.reliability_score, written by
 * matches.service.js's recordMatchAttendance; this is just the read side),
 * and mvpCount (derived live via COUNT(*) on match_mvp_awards — never a
 * denormalized profiles column, see migration 032's own comment for why).
 * Deliberately separate from GET /profile/me (which is on the
 * auth-bootstrap hot path) so these on-demand computations never add
 * latency there.
 */
export const getMyProfileStats = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    const [matchesPlayed, myGroups, reliabilityScore, mvpCount, competitiveRatings] =
      await Promise.all([
        getMatchesPlayedCount(userId),
        getMyGroups(userId),
        getReliabilityScore(userId),
        getMvpCount(userId),
        getMyCompetitiveRatings(userId),
      ]);

    return res.json({
      matchesPlayed,
      groupsCount: myGroups.length,
      reliabilityScore,
      mvpCount,
      competitiveRatings,
    });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get profile stats error",
      err,
      "Failed to fetch profile stats",
    );
  }
};

/**
 * GET /profile/me/matches-preview
 * Small, server-filtered/sorted/limited preview of the authenticated user's
 * upcoming and recent matches, for the Profile screen — never the full
 * all-time list (that's GET /matches/my/created + /matches/my/joined,
 * used by the dedicated My Matches screen).
 */
export const getMyProfileMatchesPreview = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    const [upcoming, recent] = await Promise.all([
      getUpcomingMatchesForUser(userId, 5),
      getRecentMatchesForUser(userId, 4),
    ]);

    return res.json({ upcoming, recent });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get profile matches preview error",
      err,
      "Failed to fetch matches preview",
    );
  }
};

/**
 * PUT /profile/me
 * Updates profile fields for the authenticated user.
 * Accepts partial updates — only provided fields are updated.
 */
// No existing numeric-validation convention on PUT /profile/me to be
// consistent with (age/latitude/longitude pass through entirely
// unvalidated today — a pre-existing gap, not touched here). Instead this
// mirrors the finite-number check style already established for playing
// areas' latitude/longitude just above in this same file.
const isValidTravelRadiusKm = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

export const updateMyProfile = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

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
  } = req.body;

  // Omitted entirely -> preserve existing value (handled by
  // updateProfileFields's COALESCE). Present (including explicit null) ->
  // must be a valid positive finite number, no silent coercion of strings.
  if (travelRadiusKm !== undefined && !isValidTravelRadiusKm(travelRadiusKm)) {
    return res.status(400).json({ error: "travelRadiusKm must be a finite number greater than 0" });
  }

  try {
    const updatedProfile = await updateProfileFields(userId, {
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
    });

    return res.json({ profile: updatedProfile });
  } catch (err) {
    return sendUnexpectedError(res, "Update profile error", err, "Failed to update profile");
  }
};

export const updateBasicInfo = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  const { firstName, lastName, age, gender, consentGiven } = req.body;

  // Not just a client-side gate: this step collects age and gender, so the
  // endpoint that persists them independently requires real consent rather
  // than trusting the mobile app's own "Continue" button to have blocked an
  // unconsented submission — a direct API call could otherwise skip it.
  if (consentGiven !== true) {
    return res.status(400).json({ error: "consentGiven must be true to save basic info" });
  }

  try {
    await sql`
      INSERT INTO profiles (user_id, first_name, last_name, age, gender, consent_given, consent_given_at)
      VALUES (${userId}, ${firstName}, ${lastName}, ${age}, ${gender}, true, NOW())
      ON CONFLICT (user_id)
      DO UPDATE SET
        first_name = ${firstName},
        last_name = ${lastName},
        age = ${age},
        gender = ${gender},
        consent_given = true,
        consent_given_at = NOW(),
        updated_at = NOW();
    `;
    res.json({ message: "Basic info saved" });
  } catch (err) {
    sendUnexpectedError(res, "Update basic info error", err, "Unknown error");
  }
};

export const updateSkill = async (req, res) => {
  const userId = req.userId;
  const { skillLevel } = req.body;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    await sql`
      INSERT INTO profiles (user_id, skill_level)
      VALUES (${userId}, ${skillLevel})
      ON CONFLICT (user_id)
      DO UPDATE SET skill_level = ${skillLevel}, updated_at = NOW();
    `;
    res.json({ message: "Skill updated" });
  } catch (err) {
    sendUnexpectedError(res, "Update skill error", err, "Failed to update skill");
  }
};

export const updateSports = async (req, res) => {
  const userId = req.userId;
  const { sports } = req.body;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    // Shared with PUT /profile/me's sports handling (updateProfileFields) —
    // atomically rewrites user_sports AND cleans up profile_sport_skills for
    // any sport removed from this list, so onboarding and Edit Profile can't
    // diverge in that cleanup behavior (Phase 6D-5).
    await replaceUserSports(userId, sports);

    res.json({ message: "Sports updated" });
  } catch (err) {
    sendUnexpectedError(res, "Update sports error", err, "Failed to update sports");
  }
};

export const updateLocation = async (req, res) => {
  const userId = req.userId;
  const { city } = req.body;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    await sql`
      INSERT INTO profiles (user_id, city)
      VALUES (${userId}, ${city})
      ON CONFLICT (user_id)
      DO UPDATE SET city = ${city}, updated_at = NOW();
    `;
    res.json({ message: "Location updated" });
  } catch (err) {
    sendUnexpectedError(res, "Update location error", err, "Failed to update location");
  }
};

export const uploadProfilePhoto = async (req, res) => {
  const userId = req.userId;

  if (!req.file) {
    return res.status(400).json({ error: "No image file provided." });
  }

  try {
    const existingUrl = await getProfilePhotoUrl(userId);

    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "pacee/profile_photos", resource_type: "image" },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        },
      );
      stream.end(req.file.buffer);
    });

    if (existingUrl) {
      const match = existingUrl.match(/\/upload\/v\d+\/(.+)\.[^.]+$/);
      if (match) await cloudinary.uploader.destroy(match[1]);
    }

    const photoUrl = await updateProfilePhotoUrl(userId, result.secure_url);
    return res.json({ photoUrl });
  } catch (err) {
    return sendUnexpectedError(res, "Upload profile photo error", err, "Failed to upload photo");
  }
};

export const deleteProfilePhoto = async (req, res) => {
  const userId = req.userId;

  try {
    const oldPhotoUrl = await removeProfilePhotoUrl(userId);

    if (oldPhotoUrl) {
      // Extract public_id from Cloudinary URL: everything after /upload/v{version}/
      const match = oldPhotoUrl.match(/\/upload\/v\d+\/(.+)\.[^.]+$/);
      if (match) {
        await cloudinary.uploader.destroy(match[1]);
      }
    }

    return res.json({ message: "Profile photo removed" });
  } catch (err) {
    return sendUnexpectedError(res, "Delete profile photo error", err, "Failed to remove photo");
  }
};

// ─── Profile Gallery ───────────────────────────────────────────────────────
// Fully separate from the single avatar above — never touches
// profiles.photo_url or the avatar endpoints.

/**
 * Upload every multipart file to Cloudinary in parallel via Promise.allSettled.
 * On a partial failure, destroys whatever DID upload (so nothing orphans in
 * Cloudinary) before throwing — same shape as venues.controller.js's
 * uploadVenueImages. `uploadFn` is injectable so this can be unit-tested
 * without real Cloudinary credentials; production code never overrides it.
 * @returns {Promise<{photoUrl: string, publicId: string}[]>}
 */
export const uploadGalleryPhotos = async (
  files,
  uploadFn = uploadBufferToCloudinaryWithPublicId,
) => {
  const results = await Promise.allSettled(
    (files || []).map((file) => uploadFn(file.buffer, "pacee/gallery_photos")),
  );

  const uploaded = results.filter((r) => r.status === "fulfilled").map((r) => r.value);

  if (results.some((r) => r.status === "rejected")) {
    await destroyCloudinaryPublicIds(uploaded.map((u) => u.publicId));
    throw new Error("One or more gallery photos failed to upload");
  }

  return uploaded.map((u) => ({ photoUrl: u.secureUrl, publicId: u.publicId }));
};

/**
 * GET /profile/me/photos
 */
export const getMyProfilePhotos = async (req, res) => {
  try {
    const photos = await getProfilePhotos(req.userId);
    return res.json({ photos });
  } catch (err) {
    return sendUnexpectedError(res, "Get profile photos error", err, "Failed to fetch photos");
  }
};

/**
 * POST /profile/me/photos
 */
export const uploadMyProfilePhotos = async (req, res) => {
  const files = req.files;

  if (!Array.isArray(files) || files.length === 0) {
    return res.status(400).json({ error: "No image files provided." });
  }

  try {
    const uploads = await uploadGalleryPhotos(files);
    const photos = await addProfilePhotos(req.userId, uploads);
    return res.status(201).json({ photos });
  } catch (err) {
    return sendUnexpectedError(res, "Upload profile photos error", err, "Failed to upload photos");
  }
};

/**
 * DELETE /profile/me/photos/:photoId
 */
export const deleteMyProfilePhoto = async (req, res) => {
  const { photoId } = req.params;

  try {
    const publicId = await deleteProfilePhotoService(req.userId, photoId);
    if (!publicId) {
      return res.status(404).json({ error: "Photo not found" });
    }

    await destroyCloudinaryPublicIds([publicId]);

    return res.json({ message: "Photo removed" });
  } catch (err) {
    return sendUnexpectedError(res, "Delete profile photo error", err, "Failed to remove photo");
  }
};

/**
 * PUT /profile/me/photos/order
 */
export const reorderMyProfilePhotos = async (req, res) => {
  const { order } = req.body;

  if (!Array.isArray(order) || order.length === 0) {
    return res.status(400).json({ error: "order must be a non-empty array of photo ids" });
  }

  try {
    const photos = await reorderProfilePhotos(req.userId, order);
    return res.json({ photos });
  } catch (err) {
    if (err.message === "EMPTY_ORDER") {
      return res.status(400).json({ error: "order must be a non-empty array of photo ids" });
    }
    if (err.message === "DUPLICATE_IDS") {
      return res.status(400).json({ error: "order must not contain duplicate photo ids" });
    }
    if (err.message === "FOREIGN_ID") {
      return res.status(400).json({ error: "order contains a photo id that is not yours" });
    }
    if (err.message === "INCOMPLETE_SET") {
      return res
        .status(400)
        .json({ error: "order must include every one of your current photos exactly once" });
    }
    return sendUnexpectedError(
      res,
      "Reorder profile photos error",
      err,
      "Failed to reorder photos",
    );
  }
};

// ─── Profile Preferred Playing Areas ────────────────────────────────────────
// Independent of the existing profile avatar/gallery above and of
// profiles.latitude/longitude — never touches either. No geocoding: the
// client supplies name + coordinates directly, nothing is looked up.

// No existing backend text-length precedent to reuse (bio, for example, has
// no backend-enforced max) — chosen as a reasonable cap for a short place
// name, not derived from existing code.
const MAX_AREA_NAME_LENGTH = 100;

const isFiniteNumber = (v) => typeof v === "number" && Number.isFinite(v);
const isValidLatitude = (v) => isFiniteNumber(v) && v >= -90 && v <= 90;
const isValidLongitude = (v) => isFiniteNumber(v) && v >= -180 && v <= 180;

/**
 * Trims and validates a playing-area name. Returns the trimmed name, or
 * null if invalid (never coerces a non-string, never silently truncates).
 */
const validAreaName = (name) => {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_AREA_NAME_LENGTH) return null;
  return trimmed;
};

/**
 * GET /profile/me/playing-areas
 */
export const getMyProfilePlayingAreas = async (req, res) => {
  try {
    const areas = await getProfilePlayingAreas(req.userId);
    return res.json({ areas });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get playing areas error",
      err,
      "Failed to fetch playing areas",
    );
  }
};

/**
 * POST /profile/me/playing-areas
 */
export const addMyProfilePlayingArea = async (req, res) => {
  const { name, latitude, longitude } = req.body;

  const trimmedName = validAreaName(name);
  if (!trimmedName) {
    return res
      .status(400)
      .json({ error: `name is required and must be at most ${MAX_AREA_NAME_LENGTH} characters` });
  }
  if (!isValidLatitude(latitude)) {
    return res.status(400).json({ error: "latitude must be a finite number between -90 and 90" });
  }
  if (!isValidLongitude(longitude)) {
    return res
      .status(400)
      .json({ error: "longitude must be a finite number between -180 and 180" });
  }

  try {
    const area = await addProfilePlayingArea(req.userId, {
      name: trimmedName,
      latitude,
      longitude,
    });
    return res.status(201).json({ area });
  } catch (err) {
    return sendUnexpectedError(res, "Add playing area error", err, "Failed to add playing area");
  }
};

/**
 * PUT /profile/me/playing-areas/:areaId
 * Partial update — same convention as PUT /profile/me (updateProfileFields):
 * only fields present in the body are validated/changed.
 */
export const updateMyProfilePlayingArea = async (req, res) => {
  const { areaId } = req.params;
  const { name, latitude, longitude } = req.body;

  if (name === undefined && latitude === undefined && longitude === undefined) {
    return res.status(400).json({ error: "At least one of name, latitude, longitude is required" });
  }

  let trimmedName;
  if (name !== undefined) {
    trimmedName = validAreaName(name);
    if (!trimmedName) {
      return res
        .status(400)
        .json({ error: `name must be non-empty and at most ${MAX_AREA_NAME_LENGTH} characters` });
    }
  }
  if (latitude !== undefined && !isValidLatitude(latitude)) {
    return res.status(400).json({ error: "latitude must be a finite number between -90 and 90" });
  }
  if (longitude !== undefined && !isValidLongitude(longitude)) {
    return res
      .status(400)
      .json({ error: "longitude must be a finite number between -180 and 180" });
  }

  try {
    const area = await updateProfilePlayingArea(req.userId, areaId, {
      name: trimmedName,
      latitude,
      longitude,
    });
    if (!area) {
      return res.status(404).json({ error: "Playing area not found" });
    }
    return res.json({ area });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Update playing area error",
      err,
      "Failed to update playing area",
    );
  }
};

/**
 * DELETE /profile/me/playing-areas/:areaId
 */
export const deleteMyProfilePlayingArea = async (req, res) => {
  const { areaId } = req.params;

  try {
    const deleted = await deleteProfilePlayingArea(req.userId, areaId);
    if (!deleted) {
      return res.status(404).json({ error: "Playing area not found" });
    }
    return res.json({ message: "Playing area removed" });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Delete playing area error",
      err,
      "Failed to remove playing area",
    );
  }
};

/**
 * PUT /profile/me/playing-areas/order
 */
export const reorderMyProfilePlayingAreas = async (req, res) => {
  const { order } = req.body;

  if (!Array.isArray(order) || order.length === 0) {
    return res.status(400).json({ error: "order must be a non-empty array of playing area ids" });
  }

  try {
    const areas = await reorderProfilePlayingAreas(req.userId, order);
    return res.json({ areas });
  } catch (err) {
    if (err.message === "EMPTY_ORDER") {
      return res.status(400).json({ error: "order must be a non-empty array of playing area ids" });
    }
    if (err.message === "DUPLICATE_IDS") {
      return res.status(400).json({ error: "order must not contain duplicate playing area ids" });
    }
    if (err.message === "FOREIGN_ID") {
      return res.status(400).json({ error: "order contains a playing area id that is not yours" });
    }
    if (err.message === "INCOMPLETE_SET") {
      return res
        .status(400)
        .json({ error: "order must include every one of your current playing areas exactly once" });
    }
    return sendUnexpectedError(
      res,
      "Reorder playing areas error",
      err,
      "Failed to reorder playing areas",
    );
  }
};

// ─── Profile Weekly Availability ────────────────────────────────────────────
// Preference data only — never used by Discover, match filtering/visibility,
// or venue search. Independent of the gallery/playing-areas/travel-radius
// sections above.

const isValidDayOfWeek = (v) => Number.isInteger(v) && v >= 0 && v <= 6;

/**
 * Validates one time-of-day string via the existing parseTimeToMinutes
 * utility (already used by match-duration validation) — reused here rather
 * than reinventing HH:MM parsing. Returns the parsed minutes-since-midnight,
 * or null if malformed.
 */
const validTimeMinutes = (t) => parseTimeToMinutes(t);

/**
 * GET /profile/me/availability
 */
export const getMyProfileAvailability = async (req, res) => {
  try {
    const windows = await getProfileAvailability(req.userId);
    return res.json({ windows });
  } catch (err) {
    return sendUnexpectedError(res, "Get availability error", err, "Failed to fetch availability");
  }
};

/**
 * POST /profile/me/availability
 */
export const addMyProfileAvailabilityWindow = async (req, res) => {
  const { dayOfWeek, startTime, endTime } = req.body;

  if (!isValidDayOfWeek(dayOfWeek)) {
    return res.status(400).json({ error: "dayOfWeek must be an integer between 0 and 6" });
  }
  const startMins = validTimeMinutes(startTime);
  if (startMins === null) {
    return res.status(400).json({ error: "startTime must be a valid HH:MM time" });
  }
  const endMins = validTimeMinutes(endTime);
  if (endMins === null) {
    return res.status(400).json({ error: "endTime must be a valid HH:MM time" });
  }
  if (endMins <= startMins) {
    return res
      .status(400)
      .json({ error: "endTime must be after startTime — overnight ranges are not supported" });
  }

  try {
    const window = await addProfileAvailabilityWindow(req.userId, {
      dayOfWeek,
      startTime,
      endTime,
    });
    return res.status(201).json({ window });
  } catch (err) {
    if (err.message === "OVERLAP") {
      return res
        .status(400)
        .json({ error: "This window overlaps an existing availability window for that day" });
    }
    return sendUnexpectedError(
      res,
      "Add availability error",
      err,
      "Failed to add availability window",
    );
  }
};

/**
 * PUT /profile/me/availability/:windowId
 * Partial update — same convention as playing areas: only fields present in
 * the body are validated/changed. If both startTime and endTime are given
 * together, their relationship is validated here; if only one is given, the
 * DB CHECK constraint (end_time > start_time) is the backstop, since the
 * controller doesn't know the other, currently-stored value.
 */
export const updateMyProfileAvailabilityWindow = async (req, res) => {
  const { windowId } = req.params;
  const { dayOfWeek, startTime, endTime } = req.body;

  if (dayOfWeek === undefined && startTime === undefined && endTime === undefined) {
    return res
      .status(400)
      .json({ error: "At least one of dayOfWeek, startTime, endTime is required" });
  }

  if (dayOfWeek !== undefined && !isValidDayOfWeek(dayOfWeek)) {
    return res.status(400).json({ error: "dayOfWeek must be an integer between 0 and 6" });
  }

  let startMins;
  if (startTime !== undefined) {
    startMins = validTimeMinutes(startTime);
    if (startMins === null) {
      return res.status(400).json({ error: "startTime must be a valid HH:MM time" });
    }
  }
  let endMins;
  if (endTime !== undefined) {
    endMins = validTimeMinutes(endTime);
    if (endMins === null) {
      return res.status(400).json({ error: "endTime must be a valid HH:MM time" });
    }
  }
  if (startMins !== undefined && endMins !== undefined && endMins <= startMins) {
    return res
      .status(400)
      .json({ error: "endTime must be after startTime — overnight ranges are not supported" });
  }

  try {
    const window = await updateProfileAvailabilityWindow(req.userId, windowId, {
      dayOfWeek,
      startTime,
      endTime,
    });
    if (!window) {
      return res.status(404).json({ error: "Availability window not found" });
    }
    return res.json({ window });
  } catch (err) {
    if (err.message === "OVERLAP") {
      return res
        .status(400)
        .json({ error: "This window overlaps an existing availability window for that day" });
    }
    if (err.message === "INVALID_TIME_RANGE") {
      return res.status(400).json({ error: "endTime must be after startTime" });
    }
    return sendUnexpectedError(
      res,
      "Update availability error",
      err,
      "Failed to update availability window",
    );
  }
};

/**
 * DELETE /profile/me/availability/:windowId
 */
export const deleteMyProfileAvailabilityWindow = async (req, res) => {
  const { windowId } = req.params;

  try {
    const deleted = await deleteProfileAvailabilityWindow(req.userId, windowId);
    if (!deleted) {
      return res.status(404).json({ error: "Availability window not found" });
    }
    return res.json({ message: "Availability window removed" });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Delete availability error",
      err,
      "Failed to remove availability window",
    );
  }
};

// ─── Profile Sport-Specific Skills ────────────────────────────────────────
// One skill rating per (user, sport) — independent of the existing global
// PUT /profile/skill (profiles.skill_level, kept as the fallback/compat
// value; untouched by this section) and of the Sports membership mechanism
// above (POST /profile/sports, updateSports/replaceUserSports).

const VALID_SPORT_SKILL_LEVELS = ["beginner", "intermediate", "advanced"];

const isValidSportSkillLevel = (v) => typeof v === "string" && VALID_SPORT_SKILL_LEVELS.includes(v);

/**
 * Parses a route param expected to be a positive integer sport id. Returns
 * the parsed integer, or null if malformed (never coerces "abc" to NaN and
 * silently lets it through) — same parseInt+Number.isFinite convention as
 * every other numeric-id parse in this codebase.
 */
const parseSportId = (value) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && String(parsed) === String(value).trim() ? parsed : null;
};

/**
 * GET /profile/me/sport-skills
 */
export const getMyProfileSportSkills = async (req, res) => {
  try {
    const skills = await getProfileSportSkills(req.userId);
    return res.json({ skills });
  } catch (err) {
    return sendUnexpectedError(res, "Get sport skills error", err, "Failed to fetch sport skills");
  }
};

/**
 * PUT /profile/me/sport-skills/:sportId
 * Upsert — creates the rating if none exists yet for this sport, updates it
 * otherwise. The sport must exist AND already be in the user's Sports list
 * (user_sports) — see upsertProfileSportSkill's SPORT_NOT_FOUND/
 * SPORT_NOT_SELECTED errors.
 */
export const updateMyProfileSportSkill = async (req, res) => {
  const sportId = parseSportId(req.params.sportId);
  if (sportId === null) {
    return res.status(400).json({ error: "sportId must be a valid integer" });
  }

  const { skillLevel } = req.body;
  if (!isValidSportSkillLevel(skillLevel)) {
    return res
      .status(400)
      .json({ error: `skillLevel must be one of: ${VALID_SPORT_SKILL_LEVELS.join(", ")}` });
  }

  try {
    const skill = await upsertProfileSportSkill(req.userId, sportId, skillLevel);
    return res.json({ skill });
  } catch (err) {
    if (err.message === "SPORT_NOT_FOUND") {
      return res.status(404).json({ error: "Sport not found" });
    }
    if (err.message === "SPORT_NOT_SELECTED") {
      return res.status(400).json({ error: "Select this sport before rating it" });
    }
    return sendUnexpectedError(
      res,
      "Update sport skill error",
      err,
      "Failed to update sport skill",
    );
  }
};

/**
 * DELETE /profile/me/sport-skills/:sportId
 * Removes only this sport's skill rating — never touches user_sports (that
 * remains the existing Sports mechanism's responsibility).
 */
export const deleteMyProfileSportSkill = async (req, res) => {
  const sportId = parseSportId(req.params.sportId);
  if (sportId === null) {
    return res.status(400).json({ error: "sportId must be a valid integer" });
  }

  try {
    const deleted = await deleteProfileSportSkill(req.userId, sportId);
    if (!deleted) {
      return res.status(404).json({ error: "Sport skill not found" });
    }
    return res.json({ message: "Sport skill removed" });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Delete sport skill error",
      err,
      "Failed to remove sport skill",
    );
  }
};

export const updateBio = async (req, res) => {
  const userId = req.userId;
  const { bio } = req.body;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  try {
    await sql`
      INSERT INTO profiles (user_id, bio)
      VALUES (${userId}, ${bio})
      ON CONFLICT (user_id)
      DO UPDATE SET bio = ${bio}, updated_at = NOW();
    `;
    res.json({ message: "Bio updated" });
  } catch (err) {
    sendUnexpectedError(res, "Update bio error", err, "Failed to update bio");
  }
};

/**
 * GET /profile/:userId
 * Public-safe profile for any user. 404 if not found.
 */
export const getProfileById = async (req, res) => {
  const { userId } = req.params;

  try {
    const profile = await getPublicProfile(userId);
    if (!profile) return res.status(404).json({ error: "Profile not found" });
    return res.json({ profile });
  } catch (err) {
    return sendUnexpectedError(res, "Get profile by id error", err, "Failed to fetch profile");
  }
};

/**
 * DELETE /profile/me
 * Permanently deactivate the AUTHENTICATED user's own account (Phase P12).
 * Always operates on req.userId — never a client-supplied id, so there is
 * no possibility of deleting an arbitrary account. Idempotent in effect:
 * a second call against an already-deleted account finds no matching
 * (deleted_at IS NULL) row and returns 404, never a partial second
 * deletion — see deleteMyAccount's own WHERE clause.
 */
export const deleteMyAccount = async (req, res) => {
  try {
    const { firebaseUid } = await deleteMyAccountService(req.userId);

    // Best-effort — the account is already fully deactivated at the DB
    // level above regardless of whether this succeeds. A failure here
    // (already deleted in Firebase, transient network error) must never
    // be reported to the client as "account deletion failed."
    try {
      await deleteFirebaseUser(firebaseUid);
    } catch (firebaseErr) {
      console.error("Delete Firebase user error (non-fatal):", firebaseErr.message);
    }

    return res.json({ message: "Account deleted" });
  } catch (err) {
    if (err.message === "USER_NOT_FOUND") {
      return res.status(404).json({ error: "Account not found" });
    }
    return sendUnexpectedError(res, "Delete account error", err, "Failed to delete account");
  }
};

import { sql } from "../config/db.js";
import {
  getFullProfile,
  updateProfileFields,
  getPublicProfile,
  getProfilePhotoUrl,
  updateProfilePhotoUrl,
  removeProfilePhotoUrl,
  getReliabilityScore,
} from "../services/profile.services.js";
import {
  getMatchesPlayedCount,
  getUpcomingMatchesForUser,
  getRecentMatchesForUser,
} from "../services/matches.service.js";
import { getMyGroups } from "../services/groups.service.js";
import cloudinary from "../config/cloudinary.js";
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
 * and reliability score (persisted profiles.reliability_score, written by
 * matches.service.js's recordMatchAttendance; this is just the read side).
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
    const [matchesPlayed, myGroups, reliabilityScore] = await Promise.all([
      getMatchesPlayedCount(userId),
      getMyGroups(userId),
      getReliabilityScore(userId),
    ]);

    return res.json({ matchesPlayed, groupsCount: myGroups.length, reliabilityScore });
  } catch (err) {
    return sendUnexpectedError(res, "Get profile stats error", err, "Failed to fetch profile stats");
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
      "Failed to fetch matches preview"
    );
  }
};

/**
 * PUT /profile/me
 * Updates profile fields for the authenticated user.
 * Accepts partial updates — only provided fields are updated.
 */
export const updateMyProfile = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  const { firstName, lastName, age, gender, city, bio, skillLevel, sports, latitude, longitude } =
    req.body;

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

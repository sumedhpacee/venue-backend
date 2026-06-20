import { sql } from "../config/db.js";
import {
  getFullProfile,
  updateProfileFields,
  getPublicProfile,
  getProfilePhotoUrl,
  updateProfilePhotoUrl,
  removeProfilePhotoUrl,
} from "../services/profile.services.js";
import cloudinary from "../config/cloudinary.js";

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
    console.error("Get profile error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch profile" });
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
    console.error("Update profile error:", err);
    return res.status(500).json({ error: err.message || "Failed to update profile" });
  }
};

export const updateBasicInfo = async (req, res) => {
  const userId = req.userId;

  if (!userId) {
    return res.status(400).json({ error: "User not found. Complete registration first." });
  }

  const { firstName, lastName, age, gender } = req.body;

  try {
    await sql`
      INSERT INTO profiles (user_id, first_name, last_name, age, gender)
      VALUES (${userId}, ${firstName}, ${lastName}, ${age}, ${gender})
      ON CONFLICT (user_id)
      DO UPDATE SET
        first_name = ${firstName},
        last_name = ${lastName},
        age = ${age},
        gender = ${gender},
        updated_at = NOW();
    `;
    res.json({ message: "Basic info saved" });
  } catch (err) {
    console.error("Update basic info error:", err);
    res.status(500).json({ error: err.message || "Unknown error" });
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
    console.error("Update skill error:", err);
    res.status(500).json({ error: err.message });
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
    console.error("Update sports error:", err);
    res.status(500).json({ error: err.message });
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
    console.error("Update location error:", err);
    res.status(500).json({ error: err.message });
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
    console.error("Upload profile photo error:", err);
    return res.status(500).json({ error: err.message || "Failed to upload photo" });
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
    console.error("Delete profile photo error:", err);
    return res.status(500).json({ error: err.message || "Failed to remove photo" });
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
    console.error("Update bio error:", err);
    res.status(500).json({ error: err.message });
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
    console.error("Get profile by id error:", err);
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
};

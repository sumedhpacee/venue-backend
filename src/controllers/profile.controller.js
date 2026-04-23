import { sql } from "../config/db.js";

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

  try {
    await sql`
      UPDATE profiles SET skill_level = ${skillLevel}, updated_at = NOW()
      WHERE user_id = ${userId};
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

  try {
    await sql`
      UPDATE profiles SET city = ${city}, updated_at = NOW()
      WHERE user_id = ${userId};
    `;
    res.json({ message: "Location updated" });
  } catch (err) {
    console.error("Update location error:", err);
    res.status(500).json({ error: err.message });
  }
};

export const updateBio = async (req, res) => {
  const userId = req.userId;
  const { bio } = req.body;

  try {
    await sql`
      UPDATE profiles SET bio = ${bio}, updated_at = NOW()
      WHERE user_id = ${userId};
    `;
    res.json({ message: "Bio updated" });
  } catch (err) {
    console.error("Update bio error:", err);
    res.status(500).json({ error: err.message });
  }
};

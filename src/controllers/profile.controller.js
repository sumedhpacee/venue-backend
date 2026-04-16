import { sql } from "../config/db.js";

export const updateBasicInfo = async (req, res) => {
  const { userId, firstName, lastName, age, gender } = req.body;

  try {
    await sql`
      INSERT INTO profiles (user_id, first_name, last_name, age, gender)
      VALUES (${userId}, ${firstName}, ${lastName}, ${age}, ${gender})
      ON CONFLICT (user_id)
      DO UPDATE SET
        first_name = ${firstName},
        last_name = ${lastName},
        age = ${age},
        gender = ${gender};
    `;

    res.json({ message: "Basic info saved" });
  } catch (err) {
    console.error("FULL ERROR:", err); // 👈 IMPORTANT
    console.error("ERROR MESSAGE:", err.message);
    console.error("ERROR STACK:", err.stack);

    res.status(500).json({
      error: err.message || "Unknown error",
    });
  }
};

export const updateSkill = async (req, res) => {
  const { userId, skillLevel } = req.body;

  try {
    await sql`
      UPDATE profiles
      SET skill_level = ${skillLevel}
      WHERE user_id = ${userId};
    `;

    res.json({ message: "Skill updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

export const updateSports = async (req, res) => {
  const { userId, sports } = req.body;

  try {
    await sql`DELETE FROM user_sports WHERE user_id = ${userId}`;

    for (let sportName of sports) {
      const result = await sql`
        SELECT id FROM sports WHERE name = ${sportName}
      `;

      if (result.length > 0) {
        await sql`
          INSERT INTO user_sports (user_id, sport_id)
          VALUES (${userId}, ${result[0].id});
        `;
      }
    }

    res.json({ message: "Sports updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

export const updateLocation = async (req, res) => {
  const { userId, city } = req.body;

  try {
    await sql`
      UPDATE profiles
      SET city = ${city}
      WHERE user_id = ${userId};
    `;

    res.json({ message: "Location updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

export const updateBio = async (req, res) => {
  const { userId, bio } = req.body;

  try {
    await sql`
      UPDATE profiles
      SET bio = ${bio}
      WHERE user_id = ${userId};
    `;

    res.json({ message: "Bio updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
};

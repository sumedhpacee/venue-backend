import { sql } from "../config/db.js";

export const registerUser = async (req, res) => {
  const { phone } = req.body;

  console.log("PHONE RECEIVED:", phone);

  try {
    const result = await sql`
      INSERT INTO users (phone)
      VALUES (${phone})
      ON CONFLICT (phone)
      DO UPDATE SET phone = EXCLUDED.phone
      RETURNING *;
    `;

    console.log("DB RESULT:", result);

    if (!result || result.length === 0) {
      return res.status(500).json({ error: "User not created" });
    }

    res.json(result[0]);
  } catch (err) {
    console.error("FULL ERROR:", err);
    console.error("ERROR MESSAGE:", err.message);
    console.error("ERROR STACK:", err.stack);

    res.status(500).json({
      error: err.message || "Unknown error",
    });
  }
};

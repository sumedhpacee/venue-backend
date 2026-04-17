import { sql } from "../config/db.js";
import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { upsertFirebaseUser } from "../services/auth.service.js";

const getBearerToken = (req) => {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  return authHeader.slice(7);
};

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

export const syncGoogleUser = async (req, res) => {
  const token = getBearerToken(req);

  if (!token) {
    return res.status(401).json({ error: "Missing Firebase token" });
  }

  const { firebaseUid, email, displayName, photoURL, firstName, lastName } = req.body;

  try {
    const decoded = await verifyFirebaseIdToken(token);

    if (firebaseUid && decoded.uid !== firebaseUid) {
      return res.status(401).json({ error: "Firebase UID mismatch" });
    }

    const uid = decoded.uid;

    const result = await upsertFirebaseUser({
      uid,
      email: email || decoded.email,
      displayName: displayName || decoded.name,
      photoURL: photoURL || decoded.picture,
      firstName,
      lastName,
      provider: "google",
    });

    return res.json(result);
  } catch (err) {
    console.error("Google auth sync error:", err);
    return res.status(500).json({ error: err.message || "Failed to sync Google user" });
  }
};

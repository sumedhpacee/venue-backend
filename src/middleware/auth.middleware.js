import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { getUserIdByFirebaseUid } from "../services/auth.service.js";

/**
 * Firebase authentication middleware.
 * Verifies Bearer token and attaches user info to request.
 *
 * Sets: req.firebaseUid, req.firebaseEmail, req.userId (UUID from users table)
 */
export const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization || "";

  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid authorization header" });
  }

  const token = authHeader.slice(7);

  try {
    const decoded = await verifyFirebaseIdToken(token);
    const userId = await getUserIdByFirebaseUid(decoded.uid);

    req.firebaseUid = decoded.uid;
    req.firebaseEmail = decoded.email || null;
    req.userId = userId;

    next();
  } catch (err) {
    console.error("Auth middleware error:", err.message);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

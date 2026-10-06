import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { getUserIdByFirebaseUid } from "../services/auth.service.js";
import { sql } from "../config/db.js";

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

/**
 * Requires the authenticated user to have role 'admin'. Runs AFTER requireAuth
 * (needs req.userId). 403s otherwise.
 */
export const requireAdmin = async (req, res, next) => {
  try {
    const rows = await sql`SELECT role FROM users WHERE id = ${req.userId} LIMIT 1`;
    if (rows[0]?.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }
    return next();
  } catch (err) {
    console.error("requireAdmin error:", err.message);
    return res.status(500).json({ error: "Authorization check failed" });
  }
};

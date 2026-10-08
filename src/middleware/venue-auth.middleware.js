/**
 * VenueOS — Authentication Middleware (standalone)
 */

import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { venueDb }               from "../config/db-venue.js";

const STAFF_OPTIONAL_SUFFIXES = ["/sync", "/setup", "/invites/accept"];

export const requireVenueAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization || "";

  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid authorization header" });
  }

  const token = authHeader.slice(7);

  try {
    const decoded = await verifyFirebaseIdToken(token);
    req.firebaseUid   = decoded.uid;
    req.firebaseEmail = decoded.email || null;
    req.userId        = null;

    let staffAccountId = null;
    try {
      const staffRows = await venueDb`
        SELECT id FROM staff_accounts
        WHERE  firebase_uid = ${decoded.uid}
        LIMIT  1;
      `;
      staffAccountId = staffRows[0]?.id ?? null;
    } catch (err) {
      console.warn("VenueOS staff lookup failed:", err.message);
    }
    req.staffAccountId = staffAccountId;

    const path = req.originalUrl?.split("?")[0] || req.path || "";
    const staffOptional = STAFF_OPTIONAL_SUFFIXES.some((s) => path.endsWith(s));
    if (!staffAccountId && !staffOptional) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }

    next();
  } catch (err) {
    console.error("VenueOS auth middleware error:", err.message);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

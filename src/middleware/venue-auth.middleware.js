/**
 * VenueOS — Authentication Middleware (standalone)
 */

import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { venueDb }               from "../config/db-venue.js";

const STAFF_OPTIONAL_SUFFIXES = [
  "/sync",
  "/setup",
  "/invites/accept",
  "/staff/me",
  "/staff/me/password-changed",
];

// Cache mapping firebaseUid -> { staffAccountId, expiresAt }
const STAFF_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const staffCache = new Map();

export const setStaffAuthCache = (firebaseUid, staffAccountId) => {
  if (!firebaseUid) return;
  staffCache.set(firebaseUid, {
    staffAccountId,
    expiresAt: Date.now() + STAFF_CACHE_TTL_MS,
  });
};

export const invalidateStaffAuthCache = (firebaseUid) => {
  if (firebaseUid) staffCache.delete(firebaseUid);
};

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

    // Fast-path 1: Check token custom claims directly (0ms latency, zero DB query)
    let staffAccountId = decoded.staffAccountId || decoded.staff_account_id || null;

    // Fast-path 2: In-memory TTL cache (<0.1ms latency)
    if (!staffAccountId) {
      const cached = staffCache.get(decoded.uid);
      if (cached && cached.expiresAt > Date.now()) {
        staffAccountId = cached.staffAccountId;
      }
    }

    // Fallback: Query venue database and cache result
    if (!staffAccountId) {
      try {
        const staffRows = await venueDb`
          SELECT id FROM staff_accounts
          WHERE  firebase_uid = ${decoded.uid}
          LIMIT  1;
        `;
        staffAccountId = staffRows[0]?.id ?? null;
        if (staffAccountId) {
          setStaffAuthCache(decoded.uid, staffAccountId);
        }
      } catch (err) {
        console.warn("VenueOS staff lookup failed:", err.message);
      }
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

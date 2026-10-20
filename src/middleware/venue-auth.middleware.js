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

// Cache mapping firebaseUid -> { staffAccountId, status, expiresAt }
const STAFF_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes — matches token verify cache, well within 1h token lifetime
const staffCache = new Map();

export const setStaffAuthCache = (firebaseUid, staffAccountId, status = "active") => {
  if (!firebaseUid) return;
  staffCache.set(firebaseUid, {
    staffAccountId,
    status: status || "active",
    expiresAt: Date.now() + STAFF_CACHE_TTL_MS,
  });
};

export const invalidateStaffAuthCache = (firebaseUid) => {
  if (firebaseUid) staffCache.delete(firebaseUid);
  else staffCache.clear();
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

    let staffAccountId = decoded.staffAccountId || decoded.staff_account_id || null;
    let staffStatus = "active";

    // Fast-path: In-memory TTL cache (<0.1ms latency)
    const cached = staffCache.get(decoded.uid);
    if (cached && cached.expiresAt > Date.now()) {
      staffAccountId = cached.staffAccountId;
      staffStatus = cached.status || "active";
    }

    // Fallback: Query venue database and cache result
    if (!staffAccountId) {
      try {
        const staffRows = await venueDb`
          SELECT id, status FROM staff_accounts
          WHERE  firebase_uid = ${decoded.uid}
          LIMIT  1;
        `;
        if (staffRows[0]) {
          staffAccountId = staffRows[0].id;
          staffStatus = staffRows[0].status || "active";
          setStaffAuthCache(decoded.uid, staffAccountId, staffStatus);
        } else if (decoded.email) {
          // Resolve invited staff account by verified email and link firebase_uid
          const emailRows = await venueDb`
            SELECT id, status, firebase_uid FROM staff_accounts
            WHERE lower(email) = lower(${decoded.email})
            LIMIT 1;
          `;
          if (emailRows[0]) {
            staffAccountId = emailRows[0].id;
            staffStatus = emailRows[0].status || "active";
            if (!emailRows[0].firebase_uid) {
              await venueDb`
                UPDATE staff_accounts
                SET firebase_uid = ${decoded.uid}, updated_at = NOW()
                WHERE id = ${staffAccountId};
              `;
            }
            setStaffAuthCache(decoded.uid, staffAccountId, staffStatus);
          }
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

    if (staffAccountId && staffStatus === "inactive" && !staffOptional) {
      return res.status(403).json({ error: "Staff account is suspended" });
    }

    next();
  } catch (err) {
    console.error("VenueOS auth middleware error:", err.message);
    return res.status(401).json({ error: "Invalid or expired token", details: err.message });
  }
};

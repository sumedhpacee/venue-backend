/**
 * VenueOS — Authentication Middleware (standalone)
 */

import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { venueDb }               from "../config/db-venue.js";
import { reconcileInactiveFirebase } from "../pacee-venue/services/venue-firebase-sync.js";

const STAFF_OPTIONAL_SUFFIXES = [
  "/sync",
  "/setup",
  "/invites/accept",
  "/staff/me",
  "/staff/me/password-changed",
];

/** Inactive staff may only hit invite-accept (new invitee path). /staff/me is not allowed. */
export const inactiveStaffMayUsePath = (path) => {
  const p = path || "";
  return p.endsWith("/invites/accept");
};

// Kept for call-site compatibility. Status is never read from this Map.
const staffCache = new Map();

export const setStaffAuthCache = (firebaseUid, staffAccountId, status = "active") => {
  if (!firebaseUid) return;
  staffCache.set(firebaseUid, {
    staffAccountId,
    status: status || "active",
  });
};

export const invalidateStaffAuthCache = (firebaseUid) => {
  if (firebaseUid) staffCache.delete(firebaseUid);
  else staffCache.clear();
};

/**
 * Always query staff_accounts. Do not trust JWT claims or staffCache for status.
 */
export const fetchLiveStaffAccount = async (firebaseUid, email, db = venueDb) => {
  if (firebaseUid) {
    const byUid = await db`
      SELECT id, status, firebase_uid FROM staff_accounts
      WHERE firebase_uid = ${firebaseUid}
      LIMIT 1;
    `;
    if (byUid[0]) {
      return { id: byUid[0].id, status: byUid[0].status || "active" };
    }
  }
  if (email) {
    const byEmail = await db`
      SELECT id, status, firebase_uid FROM staff_accounts
      WHERE lower(email) = lower(${email})
      LIMIT 1;
    `;
    if (byEmail[0]) {
      if (firebaseUid && !byEmail[0].firebase_uid) {
        await db`
          UPDATE staff_accounts
          SET firebase_uid = ${firebaseUid}, updated_at = NOW()
          WHERE id = ${byEmail[0].id};
        `;
      }
      return { id: byEmail[0].id, status: byEmail[0].status || "active" };
    }
  }
  return null;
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

    let staffAccountId = null;
    let staffStatus = "active";

    try {
      const live = await fetchLiveStaffAccount(decoded.uid, decoded.email || null, venueDb);
      if (live) {
        staffAccountId = live.id;
        staffStatus = live.status || "active";
        setStaffAuthCache(decoded.uid, staffAccountId, staffStatus);
      }
    } catch (err) {
      console.warn("VenueOS staff lookup failed:", err.message);
      return res.status(503).json({ error: "Unable to verify staff status" });
    }

    req.staffAccountId = staffAccountId;

    const path = req.originalUrl?.split("?")[0] || req.path || "";
    const staffOptional = STAFF_OPTIONAL_SUFFIXES.some((s) => path.endsWith(s));
    if (!staffAccountId && !staffOptional) {
      return res.status(403).json({ error: "VenueOS staff account required" });
    }

    if (
      staffAccountId &&
      String(staffStatus).toLowerCase() === "inactive" &&
      !inactiveStaffMayUsePath(path)
    ) {
      if (decoded.uid) {
        void reconcileInactiveFirebase(decoded.uid).catch((err) => {
          console.error("[VenueOS] inactive Firebase reconcile failed:", err?.message || err);
        });
      }
      return res.status(403).json({ error: "Staff account is suspended" });
    }

    next();
  } catch (err) {
    console.error("VenueOS auth middleware error:", err.message);
    return res.status(401).json({ error: "Invalid or expired token", details: err.message });
  }
};

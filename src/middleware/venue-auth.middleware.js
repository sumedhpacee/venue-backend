/**
 * ============================================================
 * VenueOS — Authentication Middleware
 * ============================================================
 *
 * Verifies a Firebase Bearer token for VenueOS requests.
 *
 * Identity resolution order:
 *
 *   1. Verify Firebase token → extract firebase_uid
 *   2. Look up staff_accounts by firebase_uid (VenueOS identity)
 *      → if found: attach req.staffAccountId
 *   3. Look up PACEE users by firebase_uid (legacy owner flow)
 *      → if found: attach req.userId (PACEE UUID)
 *   4. If neither found: still allow the request through with
 *      only req.firebaseUid — let the controller decide access.
 *      Controllers that call resolveVenueAccess() will reject
 *      cleanly with 404 "No venue found for this account."
 *
 * req properties set:
 *   req.firebaseUid      - Firebase UID (always set if token valid)
 *   req.firebaseEmail    - Firebase email (if present in token)
 *   req.staffAccountId   - VenueOS staff_accounts.id (UUID) or null
 *   req.userId           - PACEE users.id (UUID) or null
 * ============================================================
 */

import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import { venueDb }               from "../config/db-venue.js";
import { sql }                   from "../config/db.js";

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

    // ── 1. Try VenueOS staff_accounts ────────────────────────
    let staffAccountId = null;
    try {
      const staffRows = await venueDb`
        SELECT id FROM staff_accounts
        WHERE  firebase_uid = ${decoded.uid}
        LIMIT  1;
      `;
      staffAccountId = staffRows[0]?.id ?? null;
    } catch {
      // firebase_uid column may not exist yet — fall through gracefully
    }
    req.staffAccountId = staffAccountId;

    // ── 2. Try PACEE users (legacy owner flow) ────────────────
    let userId = null;
    try {
      const userRows = await sql`
        SELECT id FROM users
        WHERE  firebase_uid = ${decoded.uid}
        LIMIT  1;
      `;
      userId = userRows[0]?.id ?? null;
    } catch {
      // PACEE DB unreachable — VenueOS-only staff can still operate
    }
    req.userId = userId;

    next();
  } catch (err) {
    console.error("VenueOS auth middleware error:", err.message);
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

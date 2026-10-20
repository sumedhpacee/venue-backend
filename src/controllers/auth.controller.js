import { verifyFirebaseIdToken, createCustomToken } from "../config/firebase-admin.js";
import { verifyEmailPassword } from "../utils/firebaseAuthRest.js";
import {
  upsertUser,
  lookupEmailByPhone,
  checkPhoneExists,
  updateOnboardingStep,
  updateUserPhone,
  getAnyUserByFirebaseUid,
} from "../services/auth.service.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

/**
 * POST /auth/sync
 * Unified user sync — called after any Firebase auth (Google, email+password).
 * Verifies Firebase token, upserts user in DB, returns user data + isNewUser flag.
 */
export const syncUser = async (req, res) => {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing Firebase token" });
  }

  const token = authHeader.slice(7);
  const { phone, displayName, photoURL, provider } = req.body;

  // Verified separately from the DB work below so an invalid/expired token
  // correctly surfaces as 401 (matching requireAuth's behavior everywhere
  // else in the app) instead of falling into the generic 500 handler.
  let decoded;
  try {
    decoded = await verifyFirebaseIdToken(token);
  } catch (err) {
    console.error("Sync user — token verification failed:", err.message);
    return res.status(401).json({ error: "Invalid or expired token", details: err.message });
  }

  try {
    const firebaseUid = decoded.uid;
    const email = decoded.email || req.body.email || null;

    // Phase P12 — a deleted PACEE account must never be silently
    // resurrected by upsertUser's ON CONFLICT (firebase_uid) DO UPDATE.
    // This is a deliberate, explicit block, not an accidental gap: the
    // same Firebase credential can still sign in (we don't require
    // deleting the Firebase Auth user for this check to hold), but it
    // can never re-become a usable PACEE account without a genuinely new,
    // intentional registration/onboarding flow — which does not exist
    // yet and is out of scope for this phase.
    const existing = await getAnyUserByFirebaseUid(firebaseUid);
    if (existing?.deleted_at) {
      return res.status(403).json({ error: "This account has been deleted." });
    }

    const result = await upsertUser({
      firebaseUid,
      email,
      phone: phone || null,
      displayName: displayName || decoded.name || null,
      photoURL: photoURL || decoded.picture || null,
      provider:
        provider || (decoded.firebase?.sign_in_provider === "google.com" ? "google" : "email"),
      emailVerified: decoded.email_verified ?? false,
    });

    return res.json({
      user: {
        id: result.id,
        firebaseUid: result.firebase_uid,
        email: result.email,
        phone: result.phone,
        displayName: result.display_name,
        photoURL: result.photo_url,
        provider: result.provider,
        onboardingStep: result.onboarding_step,
        emailVerified: result.email_verified,
      },
      isNewUser: result.isNewUser,
    });
  } catch (err) {
    return sendUnexpectedError(res, "Sync user error", err, "Failed to sync user");
  }
};

/**
 * POST /auth/login-phone
 * Phone + password login. Resolves the phone to an account internally, verifies
 * the password against Firebase, and returns a custom token the client exchanges
 * via signInWithCustomToken().
 *
 * Security: the email is never returned, and "no such account" and "wrong
 * password" return the SAME generic 401 — so this endpoint cannot be used to
 * enumerate which phone numbers / emails are registered.
 */
export const loginPhone = async (req, res) => {
  const { phone, password } = req.body;

  if (!phone || !password) {
    return res.status(400).json({ error: "Phone number and password are required" });
  }

  // Single generic failure response — do not reveal which factor was wrong.
  const invalidCredentials = () =>
    res.status(401).json({ error: "Invalid phone number or password" });

  try {
    const user = await lookupEmailByPhone(phone);
    if (!user || !user.email) {
      return invalidCredentials();
    }

    const uid = await verifyEmailPassword(user.email, password);
    if (!uid) {
      return invalidCredentials();
    }

    const customToken = await createCustomToken(user.firebase_uid || uid);
    return res.json({ customToken });
  } catch (err) {
    return sendUnexpectedError(res, "Phone login error", err, "Login failed. Please try again.");
  }
};

/**
 * POST /auth/check-phone
 * Checks if a phone number is already registered.
 */
export const checkPhone = async (req, res) => {
  const { phone, excludeFirebaseUid } = req.body;

  if (!phone) {
    return res.status(400).json({ error: "Phone number is required" });
  }

  try {
    const exists = await checkPhoneExists(phone, excludeFirebaseUid || null);
    return res.json({ exists });
  } catch (err) {
    return sendUnexpectedError(res, "Check phone error", err, "Failed to check phone");
  }
};

/**
 * POST /auth/update-step (protected via requireAuth middleware)
 * Saves onboarding step progress.
 */
export const updateStep = async (req, res) => {
  const { step } = req.body;

  if (typeof step !== "number" || step < 0 || step > 9) {
    return res.status(400).json({ error: "Invalid step number" });
  }

  try {
    await updateOnboardingStep(req.firebaseUid, step);
    return res.json({ message: "Step updated", step });
  } catch (err) {
    return sendUnexpectedError(res, "Update step error", err, "Failed to update step");
  }
};

/**
 * POST /auth/complete-onboarding (protected via requireAuth middleware)
 * Marks onboarding as complete (step = 9).
 */
export const completeOnboarding = async (req, res) => {
  try {
    await updateOnboardingStep(req.firebaseUid, 9);
    return res.json({ message: "Onboarding complete" });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Complete onboarding error",
      err,
      "Failed to complete onboarding",
    );
  }
};

/**
 * POST /auth/save-phone (protected via requireAuth middleware)
 * Saves phone number during onboarding. Checks for duplicates first.
 */
export const savePhone = async (req, res) => {
  const { phone } = req.body;

  if (!phone) {
    return res.status(400).json({ error: "Phone number is required" });
  }

  try {
    const exists = await checkPhoneExists(phone, req.firebaseUid);
    if (exists) {
      return res
        .status(409)
        .json({ error: "This phone number is already registered. Please login instead." });
    }

    await updateUserPhone(req.firebaseUid, phone);
    return res.json({ message: "Phone saved" });
  } catch (err) {
    return sendUnexpectedError(res, "Save phone error", err, "Failed to save phone");
  }
};

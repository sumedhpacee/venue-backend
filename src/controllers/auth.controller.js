import { sql } from "../config/db.js";
import { verifyFirebaseIdToken } from "../config/firebase-admin.js";
import {
  upsertUser,
  lookupEmailByPhone,
  checkPhoneExists,
  updateOnboardingStep,
  updateUserPhone,
} from "../services/auth.service.js";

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

  try {
    const decoded = await verifyFirebaseIdToken(token);
    const firebaseUid = decoded.uid;
    const email = decoded.email || req.body.email || null;

    const result = await upsertUser({
      firebaseUid,
      email,
      phone: phone || null,
      displayName: displayName || decoded.name || null,
      photoURL: photoURL || decoded.picture || null,
      provider:
        provider || (decoded.firebase?.sign_in_provider === "google.com" ? "google" : "email"),
    });

    const venueCheck = await sql`
      SELECT id FROM venues WHERE owner_id = ${result.id} AND deleted_at IS NULL LIMIT 1;
    `;
    const hasVenue = venueCheck.length > 0;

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
        role: result.role,
        hasVenue,
      },
      isNewUser: result.isNewUser,
      hasVenue,
    });

  } catch (err) {
    console.error("Sync user error:", err);
    return res.status(500).json({ error: err.message || "Failed to sync user" });
  }
};

/**
 * POST /auth/lookup-email
 * Returns the email associated with a phone number.
 * Used for phone+password login: frontend looks up email, then signs in via Firebase.
 */
export const lookupEmail = async (req, res) => {
  const { phone } = req.body;

  if (!phone) {
    return res.status(400).json({ error: "Phone number is required" });
  }

  try {
    const user = await lookupEmailByPhone(phone);

    if (!user) {
      return res
        .status(404)
        .json({ error: "No account found with this phone number. Please register first." });
    }

    if (!user.email) {
      return res.status(400).json({ error: "No email linked to this phone number." });
    }

    return res.json({ email: user.email });
  } catch (err) {
    console.error("Lookup email error:", err);
    return res.status(500).json({ error: "Failed to look up email" });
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
    console.error("Check phone error:", err);
    return res.status(500).json({ error: "Failed to check phone" });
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
    console.error("Update step error:", err);
    return res.status(500).json({ error: "Failed to update step" });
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
    console.error("Complete onboarding error:", err);
    return res.status(500).json({ error: "Failed to complete onboarding" });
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
    console.error("Save phone error:", err);
    return res.status(500).json({ error: err.message || "Failed to save phone" });
  }
};

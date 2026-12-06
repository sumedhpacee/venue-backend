import admin from "firebase-admin";
import dotenv from "dotenv";

dotenv.config();

const projectId = process.env.FIREBASE_PROJECT_ID || "venueos-a2de9";
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || "firebase-adminsdk-fbsvc@venueos-a2de9.iam.gserviceaccount.com";

function formatPrivateKey(key) {
  if (!key) return null;
  let cleaned = key.trim();
  // Strip surrounding quotes if pasted with quotes into environment variables
  while (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  // Replace literal '\n' string representations with actual newlines
  cleaned = cleaned.replace(/\\n/g, "\n").replace(/\r/g, "");
  return cleaned;
}

const privateKey = formatPrivateKey(process.env.FIREBASE_PRIVATE_KEY);

if (!admin.apps.length && projectId && clientEmail && privateKey) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
    console.log(`✅ [Firebase Admin] Initialized successfully for project: ${projectId}`);
  } catch (err) {
    console.error("❌ [Firebase Admin] Initialization error:", err.message);
  }
}


// In-memory token cache to prevent repeated RSA JWT verification overhead on concurrent requests
const tokenCache = new Map();
const TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes — Firebase ID tokens are valid for 1 hour

export const verifyFirebaseIdToken = async (idToken) => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }

  const now = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.expiresAt > now) {
    return cached.decoded;
  }

  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    const expTimeMs = decoded.exp ? decoded.exp * 1000 : now + TOKEN_TTL_MS;
    const expiresAt = Math.min(now + TOKEN_TTL_MS, expTimeMs);

    tokenCache.set(idToken, { decoded, expiresAt });

    if (tokenCache.size > 2000) {
      for (const [k, v] of tokenCache.entries()) {
        if (v.expiresAt <= now) tokenCache.delete(k);
      }
    }

    return decoded;
  } catch (err) {
    console.error(`[Firebase Token Verification Error] configured projectId: ${projectId}, error: ${err.message}`);
    throw err;
  }
};

/**
 * Mint a Firebase custom token for a uid. The client exchanges it via
 * signInWithCustomToken() to establish a session — used by the phone+password
 * login flow so the backend can authenticate the user without the client ever
 * learning the account's email (prevents email enumeration / PII leakage).
 */
export const createCustomToken = async (uid) => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }

  return admin.auth().createCustomToken(uid);
};

/**
 * Delete a Firebase Auth user outright (Phase P12 — account deletion).
 * Called as the final, best-effort step after the PACEE account itself has
 * already been soft-deleted in our own DB — so even if this call fails
 * (already deleted, transient error), the account is still correctly
 * deactivated at the application layer via users.deleted_at. This step
 * exists to make the underlying login credential itself unusable, not as
 * the sole mechanism blocking access.
 */
export const deleteFirebaseUser = async (uid) => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }

  return admin.auth().deleteUser(uid);
};

const requireAuth = () => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }
  return admin.auth();
};

/** Look up Firebase Auth user by email. Returns null if not found. */
export const getFirebaseUserByEmail = async (email) => {
  try {
    return await requireAuth().getUserByEmail(email);
  } catch (err) {
    if (err?.code === "auth/user-not-found") return null;
    throw err;
  }
};

/**
 * Create a Firebase Auth user for VenueOS staff onboarding.
 * Password is never stored in VenueOS Postgres — only in Firebase.
 */
export const createFirebaseUser = async ({ email, password, displayName }) => {
  return requireAuth().createUser({
    email,
    password,
    displayName: displayName || undefined,
    emailVerified: false,
    disabled: false,
  });
};

/** Update Firebase Auth password (e.g. rotate temp password on resend). */
export const updateFirebaseUserPassword = async (uid, password) => {
  return requireAuth().updateUser(uid, { password });
};

/** Enable/disable Firebase Auth user. Caller must ensure no other active assignments. */
export const setFirebaseUserDisabled = async (uid, disabled) => {
  return requireAuth().updateUser(uid, { disabled: Boolean(disabled) });
};

/** Invalidate refresh tokens. Existing ID tokens remain valid until expiry; app-layer DB status denies them. */
export const revokeRefreshTokens = async (uid) => {
  return requireAuth().revokeRefreshTokens(uid);
};

/**
 * Firebase-hosted password setup / reset link for new invitees.
 * Compatible with existing email/password auth.
 */
export const generatePasswordSetupLink = async (email, continueUrl) => {
  const actionCodeSettings = continueUrl
    ? { url: continueUrl, handleCodeInApp: false }
    : undefined;
  return requireAuth().generatePasswordResetLink(email, actionCodeSettings);
};

import admin from "firebase-admin";
import dotenv from "dotenv";

dotenv.config();

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!admin.apps.length && projectId && clientEmail && privateKey) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

// In-memory token cache to prevent repeated RSA JWT verification overhead on concurrent requests
const tokenCache = new Map();
const TOKEN_TTL_MS = 60 * 1000; // 60 seconds

export const verifyFirebaseIdToken = async (idToken) => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }

  const now = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.expiresAt > now) {
    return cached.decoded;
  }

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

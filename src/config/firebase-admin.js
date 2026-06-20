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

export const verifyFirebaseIdToken = async (idToken) => {
  if (!admin.apps.length) {
    throw new Error("Firebase Admin is not configured");
  }

  return admin.auth().verifyIdToken(idToken);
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

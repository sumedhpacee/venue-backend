/**
 * firebaseAuthRest.js
 *
 * Thin wrapper around the Firebase Identity Toolkit REST API for the one thing
 * the Admin SDK cannot do: verify an email + password pair.
 *
 * Used by the phone+password login flow. The backend looks up the email for a
 * phone number internally, verifies the password here, and then mints a custom
 * token — so the client never receives the email and both "no such account" and
 * "wrong password" return the same generic error (no enumeration).
 */

const SIGN_IN_URL = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";

/**
 * Verify an email + password against Firebase Auth.
 *
 * @param {string} email
 * @param {string} password
 * @param {object} [opts]
 * @param {string} [opts.apiKey]    - Firebase Web API key (defaults to env).
 * @param {Function} [opts.fetchImpl] - Injectable fetch (defaults to global) — for testing.
 * @returns {Promise<string|null>} the Firebase uid (localId) on success, null on invalid credentials.
 * @throws if the API key is missing or the network/Firebase call fails unexpectedly.
 */
export const verifyEmailPassword = async (
  email,
  password,
  { apiKey = process.env.FIREBASE_WEB_API_KEY, fetchImpl = fetch } = {},
) => {
  if (!apiKey) {
    throw new Error("FIREBASE_WEB_API_KEY is not configured");
  }

  const response = await fetchImpl(`${SIGN_IN_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: false }),
  });

  // 400 = INVALID_LOGIN_CREDENTIALS / EMAIL_NOT_FOUND / INVALID_PASSWORD — all
  // map to "invalid credentials" (null). Anything else is an unexpected failure.
  if (response.status === 400) return null;

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Firebase sign-in failed (${response.status}): ${body}`);
  }

  const data = await response.json();
  return data.localId || null;
};

export const ALLOWED_ORIGINS = [
  "https://pacee.in",
  "https://www.pacee.in",
  "https://pacee-frontendtest-dzwp.vercel.app",
  "http://localhost:3000",
  "http://localhost:8081",
];

const configuredOrigins = () =>
  (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

/**
 * Shared origin check for both the REST `cors` middleware and the Socket.IO
 * server. Requests with no Origin header (native/mobile apps, curl,
 * server-to-server) are allowed since browsers are the only clients that
 * send/enforce it. Any request that DOES send an Origin header must match
 * the allowlist exactly.
 */
export const checkOrigin = (origin, callback) => {
  if (
    !origin ||
    ALLOWED_ORIGINS.includes(origin) ||
    configuredOrigins().includes(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    /^https:\/\/pacee-frontendtest(-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)
  ) {
    return callback(null, true);
  }
  return callback(new Error("Not allowed by CORS"), false);
};

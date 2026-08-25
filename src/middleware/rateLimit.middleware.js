import { rateLimit } from "express-rate-limit";

/**
 * /login-phone is brute-forceable (phone + password guessing), so it gets a
 * tighter cap than the other pre-auth endpoints.
 */
export const loginPhoneLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many login attempts. Please try again in 15 minutes." });
  },
});

/**
 * /check-phone and /sync are hit during normal signup/app-open flows, so
 * they get a more permissive cap than /login-phone.
 */
export const authLenientLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests. Please try again later." });
  },
});

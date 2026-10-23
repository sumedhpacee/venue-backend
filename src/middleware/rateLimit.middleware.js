import { ipKeyGenerator, rateLimit } from "express-rate-limit";

const venueActorKey = (req) => {
  const actorId =
    req.venueAccess?.staffAccountId || req.staffAccountId || req.firebaseUid || req.userId;
  return actorId ? `actor:${actorId}` : `ip:${ipKeyGenerator(req.ip)}`;
};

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

/**
 * create-payment-order is auth-gated and user-facing. Legitimate use can
 * retry a few times (switching venue/time before paying, abandoned
 * checkout), so this stays loose enough not to interfere with that.
 */
export const createPaymentOrderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res
      .status(429)
      .json({ error: "Too many payment order requests. Please try again in 15 minutes." });
  },
});

/**
 * verify-payment accepts a client-supplied razorpay_signature. A legitimate
 * checkout only calls this once per successful payment, so it gets a
 * tighter cap than create-payment-order. This bounds request volume, not
 * brute-force risk — the HMAC signature itself isn't guessable at any rate
 * this limiter would ever allow.
 */
export const verifyPaymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res
      .status(429)
      .json({ error: "Too many payment verification attempts. Please try again in 15 minutes." });
  },
});

/**
 * The Razorpay webhook is public (authenticated only by HMAC signature, not
 * a bearer token) and is called by Razorpay's own servers on behalf of the
 * whole platform, not by any single end user — so it can't be keyed per-user
 * and its legitimate volume isn't bounded by one user's activity.
 *
 * Assumption, not verified against Razorpay's current docs from inside this
 * change: a failed delivery is retried repeatedly by Razorpay over an
 * extended window (on the order of hours), not a tight rapid loop. This
 * limit is set generously (well above any single event's retry volume) to
 * absorb that plus concurrent events across all users, while still
 * rejecting an actual flood. Revisit the exact number once real webhook
 * volume in production is known.
 */
export const webhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests." });
  },
});

/**
 * Match creation and join requests are auth-gated but otherwise had no
 * throttle — a buggy or malicious authenticated client could otherwise spam
 * match creation or join requests with no backend-side limit. Capacity/
 * duplicate-request checks already prevent data corruption (see
 * matches.service.js), so this is purely an abuse/spam guard, not a
 * correctness one — set loose enough that no legitimate user script (swiping
 * through a feed, creating a couple of matches) would ever hit it.
 */
export const matchWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests. Please try again later." });
  },
});

/**
 * Booking creation is auth-gated and already backed by a DB-level unique
 * constraint against double-booking a slot (see bookings.service.js /
 * 019_bookings_partial_unique_slot.sql), so this is an abuse guard, not a
 * correctness one.
 */
export const bookingWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many booking attempts. Please try again later." });
  },
});

/**
 * Chat message sending over the REST fallback endpoint (the primary path is
 * Socket.IO, which isn't covered by HTTP rate limiting). Generous enough for
 * normal conversation pace while bounding a spam/flood script.
 */
export const chatMessageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many messages. Please slow down." });
  },
});

/**
 * Play Calls (Phase P11.2) reach another person directly — unlike
 * matchWriteLimiter's target (a match, already capacity/duplicate-guarded
 * at the DB level), a Play Call's "abuse" surface is unwanted repeated
 * contact with a specific human, so this is deliberately tighter than
 * matchWriteLimiter (60/15min) despite covering fewer, lighter-weight
 * write endpoints. 20 per 15 minutes comfortably covers a legitimate
 * session of browsing Discover and sending several calls, accepting/
 * declining a few, while bounding a flood of calls to many recipients.
 */
export const playCallWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests. Please try again later." });
  },
});

/**
 * Block/unblock — a safety action, not a high-frequency one. Loose enough
 * that legitimate rapid use (blocking several unwanted senders in a row)
 * never gets in the way, while still bounding a scripted flood.
 */
export const blockWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests. Please try again later." });
  },
});

/**
 * Reports (Phase P11.8) — tighter than block/unblock. A report is a
 * heavier, human-reviewed signal, and a flood of them (against one user
 * or many) is itself a form of abuse this limiter exists to bound. The
 * DB's own duplicate-open-report constraint already stops the same
 * reporter from repeatedly reporting the same user/context; this covers
 * the broader case of reporting many different users/contexts quickly.
 */
export const reportWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many reports. Please try again later." });
  },
});

/**
 * Account deletion (Phase P12) — a single legitimate user only ever needs
 * this once. Kept tight purely as a defensive/abuse bound (e.g. a broken
 * client retry-looping the request), not because repeated legitimate use
 * is expected.
 */
export const accountDeleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Too many requests. Please try again later." });
  },
});

/**
 * Invite acceptance runs after Firebase authentication and is keyed by that
 * actor. This avoids a shared proxy IP letting one invitee exhaust another
 * invitee's acceptance budget.
 */
export const venueInviteAcceptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: venueActorKey,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many invite acceptance attempts. Please try again later." });
  },
});

/**
 * Administrative invitation and access-control mutations are intentionally
 * much lower volume than ordinary VenueOS reads. Authentication and RBAC
 * still run first; this limiter only bounds an already-authorized account.
 */
export const venueInviteWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: venueActorKey,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many invitation changes. Please try again later." });
  },
});

export const venuePermissionWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: venueActorKey,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many access-control changes. Please try again later." });
  },
});

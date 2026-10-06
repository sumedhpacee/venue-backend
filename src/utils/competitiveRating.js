// Competitive Rating V1 (Phase P10) — sport/format policy + the pure Elo
// math. Keyed by the canonical sport name in the `sports` table /
// constants/data.js on mobile, same convention as
// SPORT_MIN_MATCH_DURATION_MINUTES (src/utils/matchDuration.js) — never a
// hardcoded sport id, since those are DB-assigned (SERIAL) and not
// guaranteed stable across environments.
//
// V1 scope, locked: Badminton/Tennis/Table Tennis (singles + doubles) and
// Football (five_a_side only). Cricket, Basketball, Volleyball, Swimming
// are NOT rated in V1 — matches in those sports can still be created and
// played normally, they simply never produce a rating_event.
export const SPORT_RATING_FORMATS = {
  Badminton: ["singles", "doubles"],
  Tennis: ["singles", "doubles"],
  "Table Tennis": ["singles", "doubles"],
  Football: ["five_a_side"],
};

// Exact side size required per format — enforced at side-assignment time.
// V1 requires equal sides (locked decision) — both sides always use this
// same size for a given format, there is no separate "side A size" vs
// "side B size" concept.
export const SIDE_SIZE_BY_FORMAT = {
  singles: 1,
  doubles: 2,
  five_a_side: 5,
};

export const RATING_FORMATS = ["singles", "doubles", "five_a_side"];

/** True if this exact (sportName, format) pair is eligible for Competitive Rating V1. */
export const isRatingSupported = (sportName, format) =>
  Array.isArray(SPORT_RATING_FORMATS[sportName]) &&
  SPORT_RATING_FORMATS[sportName].includes(format);

export const STARTING_RATING = 1200;
export const K_FACTOR = 32;
export const ALGORITHM_VERSION = "elo-v1";

// Games needed before "placement period complete" (locked decision: 5).
export const PLACEMENT_GAMES = 5;

// How long a submitted, not-fully-confirmed result stays eligible for
// confirmation before it's marked unverified/expired and never rated.
// Locked V1 default: 72 hours. Kept as an env-overridable constant per the
// spec's "keep this configurable if possible" — never silently changed by
// code, only by explicit deployment configuration.
export const VALIDATION_WINDOW_HOURS = Number(process.env.RATING_VALIDATION_WINDOW_HOURS) || 72;

/**
 * Pure outcome-based Elo calculation — no side effects, no DB access, no
 * rounding (rounding only ever happens at display time, per the locked
 * decision). `actualA` must be exactly 1 (win), 0.5 (draw), or 0 (loss).
 * Returns { expectedA, changeA } — apply +changeA to every player on side
 * A's pre-match rating and -changeA to every player on side B's, using the
 * SAME calculated value for every player on a side (never divided by team
 * size — locked decision, §19 of the P10 spec).
 */
export const calculateEloChange = (ratingA, ratingB, actualA, kFactor = K_FACTOR) => {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  const changeA = kFactor * (actualA - expectedA);
  return { expectedA, changeA };
};

/** Arithmetic average of an array of numeric pre-match ratings — used for doubles/team sides. */
export const averageRating = (ratings) => ratings.reduce((sum, r) => sum + r, 0) / ratings.length;

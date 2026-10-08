/**
 * Pure input validators for the Discover endpoints. Kept dependency-free so the
 * controller stays thin and the edge cases (self-swipe, malformed ids, bad
 * direction) are unit-testable without a database or HTTP layer.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value) => typeof value === "string" && UUID_RE.test(value);

export const SWIPE_DIRECTIONS = ["like", "pass", "superlike"];

/**
 * Validate the target of a swipe/unswipe.
 * @returns {string|null} an error message, or null when valid.
 */
export const validateSwipeTarget = (userId, swipeeId) => {
  if (!isUuid(swipeeId)) return "A valid swipeeId is required";
  if (swipeeId === userId) return "You can't swipe yourself";
  return null;
};

/**
 * Validate a full swipe (target + direction).
 * @returns {string|null} an error message, or null when valid.
 */
export const validateSwipeInput = (userId, swipeeId, direction) => {
  const targetError = validateSwipeTarget(userId, swipeeId);
  if (targetError) return targetError;
  if (!SWIPE_DIRECTIONS.includes(direction)) {
    return "direction must be one of: like, pass, superlike";
  }
  return null;
};

/**
 * Pure parsing + clamping for the conversation-search query params. Kept
 * dependency-free so every edge case (min length, defaults, clamping, trimming)
 * is unit-testable without a database or HTTP layer.
 */

export const MIN_SEARCH_CHARS = 2;
export const MAX_SEARCH_LIMIT = 30;
export const DEFAULT_SEARCH_LIMIT = 20;

/**
 * @param {{ q?: string, limit?: string|number, offset?: string|number }} query
 * @returns {{ q: string, limit: number, offset: number, tooShort: boolean }}
 */
export const parseSearchParams = (query = {}) => {
  const q = (query.q || "").trim();
  const limit = Math.min(
    MAX_SEARCH_LIMIT,
    Math.max(1, parseInt(query.limit, 10) || DEFAULT_SEARCH_LIMIT),
  );
  const offset = Math.max(0, parseInt(query.offset, 10) || 0);
  return { q, limit, offset, tooShort: q.length < MIN_SEARCH_CHARS };
};

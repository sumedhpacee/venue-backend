/**
 * Sends a 500 for an *unexpected* error — logs full context server-side
 * (existing convention: console.error("Context:", err)) and returns a fixed,
 * caller-supplied fallback message to the client, never err.message or any
 * other property of the error object. This exists specifically so unexpected
 * failures (e.g. a raw Postgres error) can't leak internal details in the
 * response body.
 *
 * This is only for the unexpected/fallback branch of a catch block. Known,
 * intentional error codes (err.message === "BOOKING_NOT_FOUND", etc.) are
 * unaffected — keep handling those with their own specific status/message
 * before falling through to this.
 */
export const sendUnexpectedError = (
  res,
  context,
  err,
  fallbackMessage = "Internal server error",
) => {
  const requestId = res.req?.id;
  console.error(`[${requestId ?? "no-request-id"}] ${context}:`, err);
  return res.status(500).json({ error: fallbackMessage });
};

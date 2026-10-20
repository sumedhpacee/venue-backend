/**
 * VenueOS uses the Neon HTTP tagged-template client.
 * Installed @neondatabase/serverless exposes sql.transaction() as a
 * non-interactive batch: all queries run in one Postgres transaction over HTTP.
 * There is no sequential fallback — a missing or failed transaction must fail closed.
 */

export const runVenueTransaction = async (queries, sql) => {
  if (!sql || typeof sql.transaction !== "function") {
    throw Object.assign(new Error("VenueOS database transactions are unavailable"), {
      status: 503,
    });
  }
  return sql.transaction(queries);
};

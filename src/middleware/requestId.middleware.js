import { randomUUID } from "node:crypto";

// Accepting an incoming X-Request-ID lets a caller (e.g. the mobile client,
// or a load balancer) correlate its own logs with ours across a single
// request — but only if it looks like a real ID, not arbitrary
// attacker-controlled text ending up in our logs/response header.
const VALID_INCOMING_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Attaches a correlation ID to every request: req.id, and echoed back on the
 * response as X-Request-ID. Preserves a valid incoming X-Request-ID (so a
 * caller-supplied ID threads through); generates a fresh UUID otherwise.
 * Never derived from or containing anything sensitive (no tokens, no user
 * data) — safe to log and safe to return to the client.
 */
export const requestId = (req, res, next) => {
  const incoming = req.headers["x-request-id"];
  req.id =
    typeof incoming === "string" && VALID_INCOMING_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-ID", req.id);
  next();
};

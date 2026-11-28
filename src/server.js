import "./config/neon-dns-fallback.js";
import { createServer } from "http";
import dotenv from "dotenv";
import fetch from "node-fetch";
import os from "os";

import app from "./app.js";
import { initSocket } from "./config/socket.js";

globalThis.fetch = fetch;

dotenv.config();

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);
initSocket(httpServer);

const listenWithRetry = (attempt = 0) => {
  const onError = (err) => {
    if (err?.code === "EADDRINUSE" && attempt < 15) {
      console.warn(`Port ${PORT} still in use, retrying listen (${attempt + 1}/15)...`);
      setTimeout(() => listenWithRetry(attempt + 1), 400);
      return;
    }
    console.error("Failed to bind HTTP server:", err);
    process.exit(1);
  };

  httpServer.once("error", onError);
  httpServer.listen(PORT, "0.0.0.0", () => {
    httpServer.off("error", onError);
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📡 API available at http://localhost:${PORT}`);

    const networkInterfaces = os.networkInterfaces();
    for (const interfaceName in networkInterfaces) {
      for (const iface of networkInterfaces[interfaceName]) {
        if (iface.family === "IPv4" && !iface.internal) {
          console.log(`📡 API available on network at http://${iface.address}:${PORT}`);
        }
      }
    }
  });
};

listenWithRetry();

// ─── Graceful shutdown ──────────────────────────────────────────────────────
// Neon's serverless driver (src/config/db.js) is a stateless HTTP client with
// no persistent connection or pool (its only methods are query/unsafe/transaction,
// no close/end) — there is nothing to close on the DB side.
const SHUTDOWN_TIMEOUT_MS = 10_000;

// Guards against a crash handler and a signal (or two crash handlers)
// racing each other into a second httpServer.close() while the first is
// still draining, which would throw its own error mid-shutdown.
let shuttingDown = false;

// exitCode defaults to 0 for a genuine graceful stop (SIGTERM/SIGINT). The
// crash handlers below pass exitCode: 1 explicitly — a crash-triggered
// shutdown must exit non-zero even when the HTTP drain itself completes
// cleanly, so Render's process supervisor (and any exit-code-based
// monitoring) can tell "asked to stop" apart from "something broke."
const shutdown = (signal, { exitCode = 0 } = {}) => {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`${signal} received, draining connections...`);

  const forceExit = setTimeout(() => {
    console.error(`Shutdown timed out after ${SHUTDOWN_TIMEOUT_MS}ms, forcing exit.`);
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  httpServer.close((err) => {
    clearTimeout(forceExit);
    if (err) {
      console.error("Error while closing server:", err);
      process.exit(1);
      return;
    }
    console.log("Server closed cleanly.");
    process.exit(exitCode);
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// ─── Crash safety net ───────────────────────────────────────────────────────
// Neither handler resumes normal operation after logging — per Node's own
// guidance, code state after an uncaught exception (and, since Node 15,
// treated the same way for an unhandled rejection) can't be trusted, so
// continuing to serve requests risks running against corrupted state. Both
// log with full error context, then run the same graceful-drain shutdown()
// used for SIGTERM/SIGINT and exit(1). Restarting the process is left to
// Render's process supervisor, which restarts on a non-zero exit — this app
// does not attempt to restart itself in-process.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
  shutdown("unhandledRejection", { exitCode: 1 });
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  shutdown("uncaughtException", { exitCode: 1 });
});

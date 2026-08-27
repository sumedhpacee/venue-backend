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

httpServer.listen(PORT, "0.0.0.0", () => {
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

// ─── Graceful shutdown ──────────────────────────────────────────────────────
// Neon's serverless driver (src/config/db.js) is a stateless HTTP client with
// no persistent connection or pool (its only methods are query/unsafe/transaction,
// no close/end) — there is nothing to close on the DB side.
const SHUTDOWN_TIMEOUT_MS = 10_000;

const shutdown = (signal) => {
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
    process.exit(0);
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

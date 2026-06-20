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

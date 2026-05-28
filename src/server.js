import { createServer } from "http";
import dotenv from "dotenv";
import fetch from "node-fetch";

import app from "./app.js";
import { initSocket } from "./config/socket.js";

globalThis.fetch = fetch;

dotenv.config();

const PORT = process.env.PORT || 5000;

const httpServer = createServer(app);
initSocket(httpServer);

httpServer.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 API available at http://localhost:${PORT}`);
});

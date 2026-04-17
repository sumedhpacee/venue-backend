import app from "./app.js";
import dotenv from "dotenv";
import fetch from "node-fetch";
import { initAuthTables } from "./services/auth.service.js";

globalThis.fetch = fetch;

dotenv.config();

const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
  console.log(`🚀 Server running on port ${PORT}`);
  try {
    await initAuthTables();
  } catch (err) {
    console.error("Failed to initialize database tables:", err);
  }
});

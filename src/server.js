import app from "./app.js";
import dotenv from "dotenv";
import fetch from "node-fetch";

globalThis.fetch = fetch;

dotenv.config();

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 API available at http://localhost:${PORT}`);
});

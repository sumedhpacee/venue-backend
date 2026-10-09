import express from "express";
import venuePricingRoutes from "./src/pacee-venue/routes/venue-pricing.routes.js";
import { resolveVenueAccess } from "./src/pacee-venue/services/venue-access.service.js";
import { setStaffAuthCache } from "./src/middleware/venue-auth.middleware.js";

const app = express();
app.use(express.json());

// mock requireVenueAuth
app.use((req, res, next) => {
  req.firebaseUid = "test";
  req.staffAccountId = "d6506bef-ebdb-4eb6-97f6-931c5360de47"; // known good id
  req.userId = null;
  next();
});

app.use("/pricing", venuePricingRoutes);

app.use((err, req, res, next) => {
  console.error("EXPRESS ERROR:", err);
  res.status(500).json({ error: err.message });
});

import http from "node:http";
const server = http.createServer(app);
server.listen(0, async () => {
  const port = server.address().port;
  console.log("Listening on", port);
  try {
    const res = await fetch(`http://localhost:${port}/pricing/rules`, {
      headers: { "x-venue-id": "1" }
    });
    console.log("STATUS:", res.status);
    console.log("BODY:", await res.text());
  } catch (e) {
    console.error("FETCH ERROR:", e);
  }
  process.exit(0);
});

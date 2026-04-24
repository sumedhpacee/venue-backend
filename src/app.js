import express from "express";
import cors from "cors";

import authRoutes from "./routes/auth.routes.js";
import profileRoutes from "./routes/profile.routes.js";

const app = express();

app.use(cors({
  origin: [
    "http://localhost:3000",         // local dev
    "https://pacee.in",             // production
    "https://www.pacee.in",         // production www
  ],
  credentials: true,
}));



app.use(express.json());

app.use("/auth", authRoutes);
app.use("/profile", profileRoutes);

export default app;

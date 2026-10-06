import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { createPgSql } from "./pgSql.js";

dotenv.config();

// Neon's driver is HTTP-only and can only reach Neon-hosted Postgres, never
// a plain local/CI/disposable instance — so a non-Neon DATABASE_URL (e.g. a
// Docker Postgres used for tests) falls back to a real pg-backed client with
// the same tagged-template interface, instead of failing to connect.
const isNeonHost = /\.neon\.tech/i.test(process.env.DATABASE_URL || "");

export const sql = isNeonHost
  ? neon(process.env.DATABASE_URL)
  : createPgSql(process.env.DATABASE_URL);

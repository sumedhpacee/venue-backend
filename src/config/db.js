import "./neon-dns-fallback.js";
import { neon } from "@neondatabase/serverless";
import dotenv from "dotenv";
import { createPgSql } from "./pgSql.js";

dotenv.config();

// Neon's driver is HTTP-only and can only reach Neon-hosted Postgres, never
// a plain local/CI/disposable instance — so a non-Neon DATABASE_URL (e.g. a
// Docker Postgres used for tests) falls back to a real pg-backed client with
// the same tagged-template interface, instead of failing to connect.
const dbUrl =
  process.env.DATABASE_URL ||
  process.env.NEW_VENUE_DB_URL ||
  process.env.VENUE_DATABASE_URL ||
  "";

const isNeonHost = /\.neon\.tech/i.test(dbUrl);

export const sql = isNeonHost
  ? neon(dbUrl)
  : createPgSql(dbUrl);

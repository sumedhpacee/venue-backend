import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { neon } from "@neondatabase/serverless";
import { runVenueTransaction } from "./venue-db-transaction.js";

describe("Neon HTTP driver transaction (installed @neondatabase/serverless)", () => {
  it("exposes sql.transaction as a function on neon()", () => {
    const sql = neon("postgres://user:pass@localhost/db");
    assert.equal(typeof sql.transaction, "function");
  });

  it("refuses sequential fallback when transaction is missing", async () => {
    const sqlWithoutTx = () => Promise.resolve([]);
    await assert.rejects(
      () => runVenueTransaction([sqlWithoutTx`SELECT 1`], sqlWithoutTx),
      (err) => err.status === 503 && /transactions are unavailable/i.test(err.message),
    );
  });

  it("does not swallow transaction failures", async () => {
    const sql = (_strings, ..._v) => Promise.resolve([{ ok: true }]);
    sql.transaction = async () => {
      throw new Error("deadlock");
    };
    await assert.rejects(() => runVenueTransaction([sql`SELECT 1`], sql), /deadlock/);
  });
});

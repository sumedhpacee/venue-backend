import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const { listInvoices } = await import("./venue-invoices.service.js");

function fakeDb(invoiceRows, total) {
  const calls = [];
  const db = (strings, ...values) => {
    const sql = strings.join("?");
    calls.push({ sql, values });
    return sql.includes("COUNT(*)") ? [{ total }] : invoiceRows;
  };
  return { db, calls };
}

describe("invoice list pagination boundary", () => {
  it("returns the full venue-scoped total alongside one page", async () => {
    const { db, calls } = fakeDb([
      {
        id: "invoice-1",
        invoice_number: "INV-1",
        invoice_type: "B2B Tax Invoice",
        customer_name: "Synthetic Customer",
        amount: "118.00",
        gst_amount: "18.00",
        status: "paid",
        invoice_date: "2026-10-01",
      },
    ], 205);

    const result = await listInvoices(19, { limit: 200, offset: 0 }, db);

    assert.equal(result.total, 205);
    assert.equal(result.invoices[0].invoiceNumber, "INV-1");
    assert.equal(calls.length, 2);
    assert.ok(calls.every((call) => call.values.includes(19)));
    assert.ok(calls.every((call) => call.sql.includes("i.venue_id")));
  });
});

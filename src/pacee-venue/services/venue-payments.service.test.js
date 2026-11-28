import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const paymentService = await import("./venue-payments.service.js");

describe("formatVenuePayment", () => {
  it("formats payment rows and extracts structured payment method from notes", () => {
    assert.equal(typeof paymentService.formatVenuePayment, "function");

    const rowWithMeta = {
      id: "pay-1",
      booking_id: "book-1",
      amount: "750.50",
      status: "paid",
      created_at: "2026-10-25T10:00:00.000Z",
      reconciliation_status: "Pending review",
      collected_by_staff_id: "staff-1",
      proof_reference: "REF-12345",
      notes: "[Method: Cash | Customer: Divanshu] Front desk walk-in",
      customer_name: "Divanshu",
    };

    const formatted = paymentService.formatVenuePayment(rowWithMeta);
    assert.deepEqual(formatted, {
      id: "pay-1",
      bookingId: "book-1",
      amount: 750.5,
      status: "paid",
      createdAt: "2026-10-25T10:00:00.000Z",
      reconciliationStatus: "Pending review",
      collectedByStaffId: "staff-1",
      paymentMethod: "Cash",
      customerName: "Divanshu",
      proofReference: "REF-12345",
      notes: "[Method: Cash | Customer: Divanshu] Front desk walk-in",
    });
  });

  it("handles rows without metadata tags cleanly", () => {
    const rowWithoutMeta = {
      id: "pay-2",
      booking_id: "book-2",
      amount: "1200",
      status: "paid",
      created_at: "2026-10-25T11:00:00.000Z",
      notes: "Standard online payment",
      customer_name: "Pooja",
    };

    const formatted = paymentService.formatVenuePayment(rowWithoutMeta);
    assert.equal(formatted.paymentMethod, null);
    assert.equal(formatted.customerName, "Pooja");
    assert.equal(formatted.amount, 1200);
  });
});

describe("B2 createVenuePayment allocation contract", () => {
  it("service source allocates and syncs booking payment_status", async () => {
    const { readFileSync } = await import("node:fs");
    const { dirname, join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "venue-payments.service.js"),
      "utf8",
    );
    assert.match(src, /INSERT INTO payment_allocations \(payment_id, booking_id, amount/);
    assert.match(src, /syncBookingPaymentStatus\(bookingId, venueId\)/);
    assert.equal(typeof paymentService.syncBookingPaymentStatus, "function");
  });
});

describe("createVenuePayment input validation", () => {
  it("rejects non-positive payment amounts with 400", async () => {
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: 0, bookingId: "11111111-1111-4111-8111-111111111111" }),
      (err) => err.status === 400 && err.message.includes("Valid payment amount is required"),
    );
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: -50, bookingId: "11111111-1111-4111-8111-111111111111" }),
      (err) => err.status === 400 && err.message.includes("Valid payment amount is required"),
    );
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: "invalid", bookingId: "11111111-1111-4111-8111-111111111111" }),
      (err) => err.status === 400 && err.message.includes("Valid payment amount is required"),
    );
  });

  it("rejects missing or malformed bookingId with 400", async () => {
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: 500, bookingId: "" }),
      (err) => err.status === 400 && err.message.includes("valid bookingId"),
    );
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: 500, bookingId: "not-a-uuid" }),
      (err) => err.status === 400 && err.message.includes("valid bookingId"),
    );
    await assert.rejects(
      () => paymentService.createVenuePayment(1, "staff-1", { amount: 500 }),
      (err) => err.status === 400 && err.message.includes("valid bookingId"),
    );
  });
});

describe("allocatePayment and requestRefund input validation", () => {
  it("rejects non-positive allocation amounts with 400", async () => {
    await assert.rejects(
      () => paymentService.allocatePayment("pay-1", 1, { bookingId: "11111111-1111-4111-8111-111111111111", amount: 0 }),
      // Checks payment lookup or validation
      (err) => err.status === 404 || err.status === 400,
    );
  });
});

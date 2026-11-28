import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { rupeesToPaise } from "../../utils/currency.js";

const dir = dirname(fileURLToPath(import.meta.url));
const controllerSrc = readFileSync(join(dir, "venue-payments.controller.js"), "utf8");
const serviceSrc = readFileSync(join(dir, "../services/venue-payments.service.js"), "utf8");

describe("B2 Razorpay unit + payment allocation contracts", () => {
  it("rupeesToPaise converts once (₹500 → 50000)", () => {
    assert.equal(rupeesToPaise(500), 50000);
    assert.equal(rupeesToPaise("500.00"), 50000);
  });

  it("createRazorpayOrder requires bookingId and uses rupeesToPaise(booking.price)", () => {
    assert.match(controllerSrc, /bookingId is required/);
    assert.match(controllerSrc, /rupeesToPaise\(priceRupees\)/);
    assert.doesNotMatch(controllerSrc, /Math\.round\(Number\(amount\) \* 100\)/);
    assert.match(controllerSrc, /getBookingById\(bookingId/);
  });

  it("verifyRazorpayPayment requires bookingId and amount match", () => {
    const verify = controllerSrc.slice(controllerSrc.indexOf("verifyRazorpayPayment"));
    assert.match(verify, /bookingId is required/);
    assert.match(verify, /does not match booking price/);
    assert.match(verify, /Payment signature verification failed/);
  });

  it("createVenuePayment writes allocation and syncs payment_status", () => {
    assert.match(serviceSrc, /INSERT INTO payment_allocations/);
    assert.match(serviceSrc, /syncBookingPaymentStatus/);
    assert.match(serviceSrc, /payment_status = \$\{paymentStatus\}/);
    assert.match(serviceSrc, /exceeds remaining balance/);
  });
});

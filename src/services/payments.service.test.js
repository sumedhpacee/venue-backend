import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyWebhookSignature } from "./payments.service.js";

const WEBHOOK_SECRET = "test-webhook-secret-do-not-use-in-prod";
const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

beforeEach(() => {
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
});

afterEach(() => {
  process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
});

// Real HMAC-SHA256 construction — the same algorithm the app itself uses
// (and the same one Razorpay's SDK uses) — not a stand-in for the crypto
// check. A test that mocked this out would pass even if verifyWebhookSignature
// were replaced with `return true`, which is exactly the failure mode this
// suite exists to prevent.
const realSignatureFor = (rawBody, secret = WEBHOOK_SECRET) =>
  crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

test("a real, correctly-signed webhook body is accepted", () => {
  const rawBody = JSON.stringify({ event: "payment.captured", payload: { id: "pay_test123" } });
  const signature = realSignatureFor(rawBody);

  assert.equal(verifyWebhookSignature(rawBody, signature), true);
});

test("a tampered body with the original (now-stale) signature is rejected", () => {
  const originalBody = JSON.stringify({ event: "payment.captured", payload: { amount: 50000 } });
  const signature = realSignatureFor(originalBody);

  const tamperedBody = JSON.stringify({ event: "payment.captured", payload: { amount: 5 } });

  assert.equal(verifyWebhookSignature(tamperedBody, signature), false);
});

test("a signature computed with the wrong secret is rejected", () => {
  const rawBody = JSON.stringify({ event: "payment.captured", payload: { id: "pay_test456" } });
  const wrongSecretSignature = realSignatureFor(rawBody, "not-the-real-secret");

  assert.equal(verifyWebhookSignature(rawBody, wrongSecretSignature), false);
});

test("a well-formed but arbitrary hex signature is rejected", () => {
  const rawBody = JSON.stringify({ event: "payment.captured", payload: { id: "pay_test789" } });
  const fakeSignature = crypto.randomBytes(32).toString("hex");

  assert.equal(verifyWebhookSignature(rawBody, fakeSignature), false);
});

test("a missing signature is rejected, not thrown as an uncaught error", () => {
  const rawBody = JSON.stringify({ event: "payment.captured", payload: { id: "pay_test999" } });

  assert.equal(verifyWebhookSignature(rawBody, undefined), false);
  assert.equal(verifyWebhookSignature(rawBody, ""), false);
});

test("throws a clear, specific error when RAZORPAY_WEBHOOK_SECRET is not configured", () => {
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  const rawBody = JSON.stringify({ event: "payment.captured" });

  assert.throws(
    () => verifyWebhookSignature(rawBody, "anything"),
    /RAZORPAY_WEBHOOK_NOT_CONFIGURED/,
  );
});

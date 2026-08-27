import { test } from "node:test";
import assert from "node:assert/strict";
import { rupeesToPaise } from "./currency.js";

test("₹500.00 converts to exactly 50000 paise", () => {
  assert.equal(rupeesToPaise(500.0), 50000);
});

test("₹500 (whole number) converts to exactly 50000 paise", () => {
  assert.equal(rupeesToPaise(500), 50000);
});

test('Postgres NUMERIC comes back as a string, e.g. "500.00" — still converts to 50000', () => {
  assert.equal(rupeesToPaise("500.00"), 50000);
});

test("₹19.99 converts to exactly 1999 paise (not 1998 from float drift)", () => {
  assert.equal(rupeesToPaise(19.99), 1999);
});

test("₹0.01 converts to 1 paise", () => {
  assert.equal(rupeesToPaise(0.01), 1);
});

test("₹1234.56 converts to exactly 123456 paise", () => {
  assert.equal(rupeesToPaise(1234.56), 123456);
});

test("negative amount throws instead of producing a negative charge", () => {
  assert.throws(() => rupeesToPaise(-5));
});

test("non-numeric amount throws instead of silently becoming NaN", () => {
  assert.throws(() => rupeesToPaise("abc"));
});

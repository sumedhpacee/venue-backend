import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeIndianMobile, requireIndianMobile } from "./indianMobile.js";

describe("Indian mobile validation", () => {
  it("normalizes supported local and country-code formats to E.164", () => {
    for (const input of [
      "9876543210",
      "+919876543210",
      "+91 98765 43210",
      "91-98765-43210",
      "+91 (98765) 43210",
    ]) {
      assert.equal(normalizeIndianMobile(input), "+919876543210");
    }
  });

  it("rejects invalid lengths, prefixes, and malformed content", () => {
    for (const input of [
      "987654321",
      "98765432100",
      "5876543210",
      "+915876543210",
      "+91 98765x43210",
      "++919876543210",
      "98765.43210",
      "",
    ]) {
      assert.equal(normalizeIndianMobile(input), null);
      assert.throws(
        () => requireIndianMobile(input),
        (error) => error.status === 400 && /10 digits starting with 6/i.test(error.message),
      );
    }
  });
});

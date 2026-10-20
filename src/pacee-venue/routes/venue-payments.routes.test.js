import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "venue-payments.routes.js"),
  "utf8",
);

describe("payment details mutation policy", () => {
  it("requires payments.allocate and not payments.read", () => {
    assert.match(src, /patch\([\s\S]*requirePermission\("payments\.allocate"\)/);
    assert.equal(src.includes('requirePermission("payments.read", "payments.allocate")'), false);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkOrigin } from "./corsOrigins.js";

const check = (origin) =>
  new Promise((resolve) => {
    checkOrigin(origin, (error, allowed) => resolve({ error, allowed }));
  });

describe("CORS origin policy", () => {
  it("allows the documented VenueOS test deployment", async () => {
    const result = await check("https://pacee-frontendtest-dzwp.vercel.app");
    assert.equal(result.error, null);
    assert.equal(result.allowed, true);
  });

  it("rejects an arbitrary Vercel deployment that was never configured", async () => {
    const result = await check("https://untrusted-project.vercel.app");
    assert.equal(result.allowed, false);
    assert.match(result.error?.message ?? "", /Not allowed by CORS/);
  });

  it("allows exact configured origins and loopback development origins only", async () => {
    const previous = process.env.CORS_ALLOWED_ORIGINS;
    process.env.CORS_ALLOWED_ORIGINS = "https://venue-test.example, https://other.example";

    try {
      assert.equal((await check("https://venue-test.example")).allowed, true);
      assert.equal((await check("https://venue-test.example.evil.invalid")).allowed, false);
      assert.equal((await check("http://127.0.0.1:4321")).allowed, true);
    } finally {
      if (previous === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = previous;
      }
    }
  });
});

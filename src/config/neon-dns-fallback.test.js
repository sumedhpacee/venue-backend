import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createNeonLookup, isNeonHostname, isRetryableDnsError } from "./neon-dns-fallback.js";

const neonHost = "api.c-6.us-east-2.aws.neon.tech";

const lookupOnce = (fn, hostname, options = {}) =>
  new Promise((resolve, reject) => {
    fn(hostname, options, (err, address, family) => {
      if (err) reject(err);
      else resolve({ address, family });
    });
  });

describe("isNeonHostname", () => {
  it("matches Neon compute and HTTP API hosts", () => {
    assert.equal(isNeonHostname(neonHost), true);
    assert.equal(isNeonHostname("ep-patient-lake-b46ick3e-pooler.c-6.us-east-2.aws.neon.tech"), true);
    assert.equal(isNeonHostname("neon.tech"), false);
    assert.equal(isNeonHostname("localhost"), false);
  });
});

describe("isRetryableDnsError", () => {
  it("retries only resolver misses", () => {
    assert.equal(isRetryableDnsError({ code: "ENOTFOUND" }), true);
    assert.equal(isRetryableDnsError({ code: "EAI_AGAIN" }), true);
    assert.equal(isRetryableDnsError({ code: "EREFUSED" }), true);
    assert.equal(isRetryableDnsError({ code: "ETIMEDOUT" }), false);
  });
});

describe("createNeonLookup", () => {
  it("leaves non-Neon hosts on the system resolver", async () => {
    let fallbackCalls = 0;
    const lookup = createNeonLookup({
      lookup: (_host, _opts, cb) => cb(null, "127.0.0.1", 4),
      resolve4: async () => {
        fallbackCalls += 1;
        return ["1.2.3.4"];
      },
    });

    const result = await lookupOnce(lookup, "example.com");
    assert.deepEqual(result, { address: "127.0.0.1", family: 4 });
    assert.equal(fallbackCalls, 0);
  });

  it("falls back to a public resolver when Neon DNS is refused", async () => {
    let fallbackHost;
    const lookup = createNeonLookup({
      lookup: (_host, _opts, cb) => {
        const err = Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
        cb(err);
      },
      resolve4: async (host) => {
        fallbackHost = host;
        return ["52.14.39.200"];
      },
    });

    const result = await lookupOnce(lookup, neonHost);
    assert.equal(fallbackHost, neonHost);
    assert.deepEqual(result, { address: "52.14.39.200", family: 4 });
  });

  it("does not hide a Neon host that the system resolver already found", async () => {
    let fallbackCalls = 0;
    const lookup = createNeonLookup({
      lookup: (_host, _opts, cb) => cb(null, "3.23.186.13", 4),
      resolve4: async () => {
        fallbackCalls += 1;
        return ["9.9.9.9"];
      },
    });

    const result = await lookupOnce(lookup, neonHost);
    assert.deepEqual(result, { address: "3.23.186.13", family: 4 });
    assert.equal(fallbackCalls, 0);
  });

  it("keeps the original miss when the public resolver also fails", async () => {
    const original = Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    const lookup = createNeonLookup({
      lookup: (_host, _opts, cb) => cb(original),
      resolve4: async () => {
        throw Object.assign(new Error("query refused"), { code: "EREFUSED" });
      },
      // Must fail IPv6 too — otherwise a live public resolver can still succeed on CI.
      resolve6: async () => {
        throw Object.assign(new Error("query refused"), { code: "EREFUSED" });
      },
    });

    await assert.rejects(() => lookupOnce(lookup, neonHost), (err) => {
      assert.equal(err, original);
      return true;
    });
  });
});

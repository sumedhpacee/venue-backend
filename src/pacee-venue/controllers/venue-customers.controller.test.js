import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const { walkIn } = await import("./venue-customers.controller.js");

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

describe("walk-in customer phone boundary", () => {
  it("returns a clear 400 response for a malformed non-string phone", async () => {
    const res = responseRecorder();
    await walkIn(
      { venueAccess: { venueId: 19 }, body: { name: "Walk In", phone: 9876543210 } },
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /10 digits starting with 6/i);
  });
});

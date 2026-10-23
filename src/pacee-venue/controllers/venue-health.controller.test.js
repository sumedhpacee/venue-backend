import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createVenueReadinessHandler, getVenueLiveness } from "./venue-health.controller.js";

const responseRecorder = () => ({
  statusCode: 200,
  body: undefined,
  headers: {},
  setHeader(name, value) {
    this.headers[name.toLowerCase()] = value;
  },
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

describe("VenueOS health checks", () => {
  it("keeps liveness independent from the database", () => {
    const res = responseRecorder();
    getVenueLiveness({}, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.liveness.status, "alive");
    assert.equal(res.body.database, undefined);
    assert.equal(res.headers["cache-control"], "no-store");
  });

  it("reports ready only after the VenueOS database probe succeeds", async () => {
    let query = "";
    const db = async (strings) => {
      query = strings.join("");
      return [{ ok: 1 }];
    };
    const res = responseRecorder();
    await createVenueReadinessHandler({ db, now: () => 25 })({}, res);

    assert.match(query, /select\s+1/i);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.readiness.status, "ready");
    assert.equal(res.body.database.status, "connected");
  });

  it("fails closed without leaking database error details", async () => {
    const db = async () => {
      throw new Error("password=do-not-leak host=protected.example");
    };
    const res = responseRecorder();
    await createVenueReadinessHandler({ db })({}, res);

    assert.equal(res.statusCode, 503);
    assert.equal(res.body.readiness.status, "not_ready");
    assert.equal(res.body.database.status, "disconnected");
    assert.doesNotMatch(JSON.stringify(res.body), /do-not-leak|protected\.example/);
  });
});

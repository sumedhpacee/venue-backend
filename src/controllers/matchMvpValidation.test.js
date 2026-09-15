import { test } from "node:test";
import assert from "node:assert/strict";

import { setMatchMvp } from "./matches.controller.js";

// Pure unit test of the controller's pre-DB input validation — a missing/
// non-string userId is rejected with a 400 before any query runs, so this
// needs no database connection. Same rationale/pattern as
// sportSkillsValidation.test.js.

const fakeRes = () => {
  const res = { statusCode: null, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

test("PUT rejects a missing userId", async () => {
  const req = { userId: "creator-1", params: { matchId: "m1" }, body: {} };
  const res = fakeRes();
  await setMatchMvp(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /userId/);
});

test("PUT rejects a non-string userId", async () => {
  const req = { userId: "creator-1", params: { matchId: "m1" }, body: { userId: 12345 } };
  const res = fakeRes();
  await setMatchMvp(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects an empty-string userId", async () => {
  const req = { userId: "creator-1", params: { matchId: "m1" }, body: { userId: "" } };
  const res = fakeRes();
  await setMatchMvp(req, res);
  assert.equal(res.statusCode, 400);
});

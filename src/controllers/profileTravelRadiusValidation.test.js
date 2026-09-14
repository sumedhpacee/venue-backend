import { test } from "node:test";
import assert from "node:assert/strict";

import { updateMyProfile } from "./profile.controller.js";

// Pure unit tests of updateMyProfile's pre-DB travelRadiusKm validation —
// same rationale as profilePlayingAreasValidation.test.js: no DB needed,
// invalid input is rejected with a 400 before any query runs.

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

test("rejects 0", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: 0 } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /travelRadiusKm/);
});

test("rejects a negative value", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: -10 } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
});

test("rejects NaN", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: NaN } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
});

test("rejects Infinity", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: Infinity } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
});

test("rejects a numeric string — no silent coercion", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: "15" } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
});

test("rejects an explicit null (only omission preserves the existing value)", async () => {
  const req = { userId: "u1", body: { travelRadiusKm: null } };
  const res = fakeRes();
  await updateMyProfile(req, res);
  assert.equal(res.statusCode, 400);
});

// "Omission preserves the existing value" is intentionally NOT unit-tested
// here — it can't be verified without letting updateMyProfile proceed to a
// real updateProfileFields/DB call, which would mean this "pure" validation
// test file making a live write attempt against whatever DATABASE_URL is
// configured (a real, shared, non-test database outside this repo's
// disposable-Postgres test flow). That behavior is verified for real,
// safely, against an isolated test DB in
// profileTravelRadius.service.test.js's "omitting travelRadiusKm ... does
// not erase the existing radius" test instead.

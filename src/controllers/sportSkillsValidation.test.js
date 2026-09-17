import { test } from "node:test";
import assert from "node:assert/strict";

import { updateMyProfileSportSkill, deleteMyProfileSportSkill } from "./profile.controller.js";

// Pure unit tests of the controller's pre-DB input validation — sportId and
// skillLevel are rejected with a 400 before any query runs, so these need
// no database connection. Same rationale/pattern as
// profilePlayingAreasValidation.test.js / profileAvailabilityValidation.test.js.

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

test("PUT rejects a non-numeric sportId", async () => {
  const req = { userId: "u1", params: { sportId: "abc" }, body: { skillLevel: "beginner" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /sportId/);
});

test("PUT rejects a sportId with trailing garbage (no silent parseInt truncation)", async () => {
  const req = { userId: "u1", params: { sportId: "1abc" }, body: { skillLevel: "beginner" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects a fractional sportId", async () => {
  const req = { userId: "u1", params: { sportId: "1.5" }, body: { skillLevel: "beginner" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects a missing skillLevel", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: {} };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /skillLevel/);
});

test("PUT rejects an empty-string skillLevel", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: { skillLevel: "" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects an out-of-enum skillLevel (\"expert\")", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: { skillLevel: "expert" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects a capitalized skillLevel (\"Beginner\") — no silent case coercion", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: { skillLevel: "Beginner" } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects a null skillLevel", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: { skillLevel: null } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects a numeric skillLevel", async () => {
  const req = { userId: "u1", params: { sportId: "1" }, body: { skillLevel: 123 } };
  const res = fakeRes();
  await updateMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
});

test("DELETE rejects a non-numeric sportId", async () => {
  const req = { userId: "u1", params: { sportId: "abc" } };
  const res = fakeRes();
  await deleteMyProfileSportSkill(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /sportId/);
});

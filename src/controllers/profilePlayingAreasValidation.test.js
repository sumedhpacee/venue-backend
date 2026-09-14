import { test } from "node:test";
import assert from "node:assert/strict";

import { addMyProfilePlayingArea, updateMyProfilePlayingArea } from "./profile.controller.js";

// Pure unit tests of the controller's pre-DB input validation — name/lat/lng
// are rejected with a 400 before any query runs, so these need no database
// connection and no auth middleware; a minimal fake req/res is enough.
// (Same rationale as profileGalleryUpload.test.js: no mock.module available
// in this environment, so anything that doesn't need real I/O is tested via
// plain function calls instead.)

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

test("POST rejects a missing name", async () => {
  const req = { userId: "u1", body: { latitude: 18.5, longitude: 73.9 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /name/);
});

test("POST rejects a whitespace-only name", async () => {
  const req = { userId: "u1", body: { name: "   ", latitude: 18.5, longitude: 73.9 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects a name over the maximum length", async () => {
  const req = {
    userId: "u1",
    body: { name: "x".repeat(101), latitude: 18.5, longitude: 73.9 },
  };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects a non-numeric latitude (string) — no silent coercion", async () => {
  const req = { userId: "u1", body: { name: "Kharadi", latitude: "18.5", longitude: 73.9 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /latitude/);
});

test("POST rejects an out-of-range latitude", async () => {
  const req = { userId: "u1", body: { name: "Kharadi", latitude: 91, longitude: 73.9 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects NaN latitude", async () => {
  const req = { userId: "u1", body: { name: "Kharadi", latitude: NaN, longitude: 73.9 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects Infinity longitude", async () => {
  const req = { userId: "u1", body: { name: "Kharadi", latitude: 18.5, longitude: Infinity } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects an out-of-range longitude", async () => {
  const req = { userId: "u1", body: { name: "Kharadi", latitude: 18.5, longitude: 181 } };
  const res = fakeRes();
  await addMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT (partial update) rejects when no fields at all are provided", async () => {
  const req = { userId: "u1", params: { areaId: "a1" }, body: {} };
  const res = fakeRes();
  await updateMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects an invalid latitude even when other fields are omitted (partial update still validates what's given)", async () => {
  const req = { userId: "u1", params: { areaId: "a1" }, body: { latitude: "not-a-number" } };
  const res = fakeRes();
  await updateMyProfilePlayingArea(req, res);
  assert.equal(res.statusCode, 400);
});

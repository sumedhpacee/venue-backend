import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addMyProfileAvailabilityWindow,
  updateMyProfileAvailabilityWindow,
} from "./profile.controller.js";

// Pure unit tests of the controller's pre-DB input validation — same
// rationale as profilePlayingAreasValidation.test.js / profileTravelRadiusValidation.test.js:
// invalid input is rejected with a 400 before any query runs, so these need
// no database connection.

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

test("POST rejects a missing dayOfWeek", async () => {
  const req = { userId: "u1", body: { startTime: "19:00", endTime: "22:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /dayOfWeek/);
});

test("POST rejects a non-integer dayOfWeek", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 1.5, startTime: "19:00", endTime: "22:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects dayOfWeek out of range (7)", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 7, startTime: "19:00", endTime: "22:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects dayOfWeek out of range (-1)", async () => {
  const req = { userId: "u1", body: { dayOfWeek: -1, startTime: "19:00", endTime: "22:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects a malformed startTime", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 1, startTime: "not-a-time", endTime: "22:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /startTime/);
});

test("POST rejects a malformed endTime", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 1, startTime: "19:00", endTime: "25:99" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /endTime/);
});

test("POST rejects startTime equal to endTime", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 1, startTime: "19:00", endTime: "19:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("POST rejects an overnight range (endTime before startTime)", async () => {
  const req = { userId: "u1", body: { dayOfWeek: 1, startTime: "23:00", endTime: "01:00" } };
  const res = fakeRes();
  await addMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /overnight/);
});

test("PUT rejects an empty update payload", async () => {
  const req = { userId: "u1", params: { windowId: "w1" }, body: {} };
  const res = fakeRes();
  await updateMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects an invalid dayOfWeek even in a partial update", async () => {
  const req = { userId: "u1", params: { windowId: "w1" }, body: { dayOfWeek: 9 } };
  const res = fakeRes();
  await updateMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

test("PUT rejects startTime >= endTime when both are supplied together", async () => {
  const req = {
    userId: "u1",
    params: { windowId: "w1" },
    body: { startTime: "20:00", endTime: "19:00" },
  };
  const res = fakeRes();
  await updateMyProfileAvailabilityWindow(req, res);
  assert.equal(res.statusCode, 400);
});

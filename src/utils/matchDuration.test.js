import { test } from "node:test";
import assert from "node:assert/strict";

import { validateMatchDuration, parseTimeToMinutes } from "./matchDuration.js";

// ── Badminton (min 40) ──────────────────────────────────────────────────────

test("Badminton 1-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Badminton", "18:00", "18:01"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 40,
  );
});

test("Badminton 39-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Badminton", "18:00", "18:39"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 40,
  );
});

test("Badminton 40-minute match is accepted", () => {
  assert.doesNotThrow(() => validateMatchDuration("Badminton", "18:00", "18:40"));
});

// ── Football (min 60) ────────────────────────────────────────────────────────

test("Football 59-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Football", "18:00", "18:59"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 60,
  );
});

test("Football 60-minute match is accepted", () => {
  assert.doesNotThrow(() => validateMatchDuration("Football", "18:00", "19:00"));
});

// ── Cricket (min 60) ─────────────────────────────────────────────────────────

test("Cricket 59-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Cricket", "18:00", "18:59"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 60,
  );
});

test("Cricket 60-minute match is accepted", () => {
  assert.doesNotThrow(() => validateMatchDuration("Cricket", "18:00", "19:00"));
});

// ── Table Tennis (min 40) ────────────────────────────────────────────────────

test("Table Tennis 39-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Table Tennis", "18:00", "18:39"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 40,
  );
});

test("Table Tennis 40-minute match is accepted", () => {
  assert.doesNotThrow(() => validateMatchDuration("Table Tennis", "18:00", "18:40"));
});

// ── Basketball (min 60) — same tier as Football/Cricket, spot-check ─────────

test("Basketball 59-minute match is rejected", () => {
  assert.throws(
    () => validateMatchDuration("Basketball", "18:00", "18:59"),
    (err) => err.message === "DURATION_TOO_SHORT" && err.minDuration === 60,
  );
});

test("Basketball 60-minute match is accepted", () => {
  assert.doesNotThrow(() => validateMatchDuration("Basketball", "18:00", "19:00"));
});

// ── Invalid end time / malformed input ───────────────────────────────────────

test("end time equal to start time is rejected (zero duration)", () => {
  assert.throws(
    () => validateMatchDuration("Badminton", "18:00", "18:00"),
    (err) => err.message === "END_NOT_AFTER_START",
  );
});

test("end time before start time is rejected (negative duration)", () => {
  assert.throws(
    () => validateMatchDuration("Badminton", "18:30", "18:00"),
    (err) => err.message === "END_NOT_AFTER_START",
  );
});

test("malformed start/end time strings are rejected, not silently coerced", () => {
  assert.throws(
    () => validateMatchDuration("Badminton", "not-a-time", "18:40"),
    (err) => err.message === "INVALID_TIME_FORMAT",
  );
  assert.throws(
    () => validateMatchDuration("Badminton", "18:00", "25:00"),
    (err) => err.message === "INVALID_TIME_FORMAT",
  );
});

// ── No-op cases: nothing to validate without both ends ───────────────────────

test("missing endTime (flexible/open-ended match) is not validated — no throw", () => {
  assert.doesNotThrow(() => validateMatchDuration("Badminton", "18:00", null));
  assert.doesNotThrow(() => validateMatchDuration("Badminton", "18:00", undefined));
});

test("missing startTime is not validated — no throw", () => {
  assert.doesNotThrow(() => validateMatchDuration("Badminton", null, "18:40"));
});

// ── Sports with no defined minimum (product policy only covers six sports) ──

test("a sport with no defined minimum (e.g. Tennis) is never rejected for duration, only end<=start", () => {
  assert.doesNotThrow(() => validateMatchDuration("Tennis", "18:00", "18:05"));
  assert.throws(
    () => validateMatchDuration("Tennis", "18:00", "18:00"),
    (err) => err.message === "END_NOT_AFTER_START",
  );
});

// ── parseTimeToMinutes ────────────────────────────────────────────────────────

test("parseTimeToMinutes accepts HH:MM and HH:MM:SS, rejects garbage", () => {
  assert.equal(parseTimeToMinutes("18:30"), 18 * 60 + 30);
  assert.equal(parseTimeToMinutes("18:30:00"), 18 * 60 + 30);
  assert.equal(parseTimeToMinutes("00:00"), 0);
  assert.equal(parseTimeToMinutes("23:59"), 23 * 60 + 59);
  assert.equal(parseTimeToMinutes("24:00"), null);
  assert.equal(parseTimeToMinutes(""), null);
  assert.equal(parseTimeToMinutes(null), null);
  assert.equal(parseTimeToMinutes(undefined), null);
});

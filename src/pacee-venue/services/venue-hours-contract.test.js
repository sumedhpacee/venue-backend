import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { formatHour, parseHoursPutBody } from "./venue-hours-contract.js";

const dir = dirname(fileURLToPath(import.meta.url));
const serviceSrc = readFileSync(join(dir, "venue-setup.service.js"), "utf8");
const controllerSrc = readFileSync(join(dir, "../controllers/venue-setup.controller.js"), "utf8");

function failStatus(fn) {
  try {
    fn();
    assert.fail("expected validation error");
  } catch (err) {
    assert.equal(err.status, 400);
    return err;
  }
}

function mondayOpen(overrides = {}) {
  return {
    dayOfWeek: 1,
    closed: false,
    openTime: "06:00",
    closeTime: "22:00",
    ...overrides,
  };
}

describe("parseHoursPutBody", () => {
  it("rejects a missing, non-array, or empty days wrapper", () => {
    assert.equal(failStatus(() => parseHoursPutBody({ hours: [mondayOpen()] })).message, "days array is required");
    assert.equal(failStatus(() => parseHoursPutBody({})).message, "days array is required");
    assert.equal(failStatus(() => parseHoursPutBody({ days: [] })).message, "days array is required");
  });

  it("rejects dayOfWeek outside 0–6", () => {
    assert.match(failStatus(() => parseHoursPutBody({ days: [mondayOpen({ dayOfWeek: 7 })] })).message, /0–6/);
    assert.match(failStatus(() => parseHoursPutBody({ days: [mondayOpen({ dayOfWeek: -1 })] })).message, /0–6/);
    assert.match(failStatus(() => parseHoursPutBody({ days: [mondayOpen({ dayOfWeek: "Mon" })] })).message, /0–6/);
  });

  it("accepts every day 0 through 6", () => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => mondayOpen({ dayOfWeek }));
    const parsed = parseHoursPutBody({ days });
    assert.deepEqual(parsed.map((d) => d.dayOfWeek), [0, 1, 2, 3, 4, 5, 6]);
  });

  it("treats closed as authoritative and ignores isOpen", () => {
    const parsed = parseHoursPutBody({
      days: [mondayOpen({ isOpen: false, closed: false })],
    });
    assert.equal(parsed[0].closed, false);
    assert.equal(parsed[0].openTime, "06:00");
  });

  it("allows null times on a closed day", () => {
    const parsed = parseHoursPutBody({
      days: [{ dayOfWeek: 0, closed: true }],
    });
    assert.equal(parsed[0].closed, true);
    assert.equal(parsed[0].openTime, null);
    assert.equal(parsed[0].closeTime, null);
  });

  it("requires times when the day is open", () => {
    assert.match(
      failStatus(() => parseHoursPutBody({ days: [{ dayOfWeek: 1, closed: false }] })).message,
      /openTime and closeTime are required/,
    );
  });

  it("accepts 06:00–22:00 and rejects equal or inverted times", () => {
    const ok = parseHoursPutBody({ days: [mondayOpen()] });
    assert.equal(ok[0].openTime, "06:00");
    assert.equal(ok[0].closeTime, "22:00");
    assert.match(
      failStatus(() => parseHoursPutBody({ days: [mondayOpen({ openTime: "22:00", closeTime: "22:00" })] })).message,
      /openTime must be before closeTime/,
    );
    assert.match(
      failStatus(() => parseHoursPutBody({ days: [mondayOpen({ openTime: "22:00", closeTime: "06:00" })] })).message,
      /openTime must be before closeTime/,
    );
  });
});

describe("PUT then GET uses the same semantic values", () => {
  it("round-trips every weekday including Sunday=0", () => {
    const days = [
      { dayOfWeek: 0, closed: true },
      { dayOfWeek: 1, closed: false, openTime: "06:30", closeTime: "21:00" },
      { dayOfWeek: 2, closed: false, openTime: "07:00", closeTime: "20:00" },
      { dayOfWeek: 3, closed: false, openTime: "06:00", closeTime: "22:00" },
      { dayOfWeek: 4, closed: false, openTime: "08:00", closeTime: "18:00" },
      { dayOfWeek: 5, closed: false, openTime: "09:00", closeTime: "17:00" },
      { dayOfWeek: 6, closed: true, openTime: "10:00", closeTime: "16:00" },
    ];
    const parsed = parseHoursPutBody({ days });
    const hours = parsed.map((day, idx) =>
      formatHour({
        id: `row-${idx}`,
        venue_id: 10,
        day_of_week: day.dayOfWeek,
        open_time: day.openTime,
        close_time: day.closeTime,
        closed: day.closed,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      }),
    );
    assert.equal(hours.length, 7);
    assert.equal(hours[0].dayOfWeek, 0);
    assert.equal(hours[0].closed, true);
    assert.equal(hours[0].openTime, null);
    assert.equal(hours[1].dayOfWeek, 1);
    assert.equal(hours[1].openTime, "06:30");
    assert.equal(hours[1].closeTime, "21:00");
    assert.equal(hours[1].closed, false);
    assert.equal(hours[6].dayOfWeek, 6);
    assert.equal(hours[6].closed, true);
    assert.equal(hours[6].openTime, "10:00");
  });

  it("keeps venue 10 hours distinct from venue 20", () => {
    const a = formatHour({
      id: "a",
      venue_id: 10,
      day_of_week: 1,
      open_time: "06:00",
      close_time: "22:00",
      closed: false,
    });
    const b = formatHour({
      id: "b",
      venue_id: 20,
      day_of_week: 1,
      open_time: "09:00",
      close_time: "17:00",
      closed: false,
    });
    assert.equal(a.venueId, 10);
    assert.equal(b.venueId, 20);
    assert.notEqual(a.openTime, b.openTime);
  });
});

describe("hours routes stay on the scored venue", () => {
  it("getHours and putHours never score venues[0]", () => {
    assert.doesNotMatch(serviceSrc, /venues\[0\]/);
    assert.match(serviceSrc, /parseHoursPutBody/);
    assert.match(controllerSrc, /svc\.getHours\(access\.venueId\)/);
    assert.match(controllerSrc, /svc\.putHours\(access\.venueId, access, req\.body/);
  });
});

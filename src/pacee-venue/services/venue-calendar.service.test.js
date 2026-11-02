import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const calendarService = await import("./venue-calendar.service.js");

describe("buildCalendarSlotGrid", () => {
  it("generates hourly slots based on open and close times", () => {
    const slots = calendarService.buildCalendarSlotGrid({
      openTime: "06:00:00",
      closeTime: "09:00:00",
      bookings: [],
      pricingRows: [{ start_time: "06:00:00", end_time: "09:00:00", price: 600 }],
    });

    assert.equal(slots.length, 3);
    assert.deepEqual(slots[0], {
      startTime: "06:00",
      endTime: "07:00",
      isBooked: false,
      isBlocked: false,
      price: 600,
      booking: null,
      allocation: null,
    });
    assert.equal(slots[1].startTime, "07:00");
    assert.equal(slots[2].startTime, "08:00");
  });

  it("marks slot as booked when booking matches startTime", () => {
    const slots = calendarService.buildCalendarSlotGrid({
      openTime: "06:00:00",
      closeTime: "08:00:00",
      bookings: [
        {
          id: "book-1",
          start_time: "06:00:00",
          end_time: "07:00:00",
          customer_name: "Rahul",
          sport_name: "Badminton",
          status: "confirmed",
        },
      ],
      pricingRows: [],
    });

    assert.equal(slots[0].isBooked, true);
    assert.equal(slots[0].isBlocked, false);
    assert.deepEqual(slots[0].booking, {
      id: "book-1",
      customerName: "Rahul",
      sportName: "Badminton",
      status: "confirmed",
    });

    assert.equal(slots[1].isBooked, false);
  });

  it("marks slot as blocked and booked when an active facility allocation overlaps", () => {
    const slots = calendarService.buildCalendarSlotGrid({
      openTime: "08:00:00",
      closeTime: "11:00:00",
      bookings: [],
      allocations: [
        {
          id: "alloc-1",
          facility_id: "fac-1",
          facility_name: "Court 1",
          kind: "maintenance",
          starts_at: "2026-10-25T09:00:00.000Z",
          ends_at: "2026-10-25T10:00:00.000Z",
        },
      ],
      date: "2026-10-25",
    });

    assert.equal(slots[0].isBooked, false); // 08:00 - 09:00
    assert.equal(slots[1].isBooked, true);  // 09:00 - 10:00
    assert.equal(slots[1].isBlocked, true);
    assert.deepEqual(slots[1].allocation, {
      id: "alloc-1",
      kind: "maintenance",
      facilityId: "fac-1",
      facilityName: "Court 1",
    });
    assert.equal(slots[1].booking.status, "blocked");
    assert.equal(slots[1].booking.customerName, "MAINTENANCE (Court 1)");
    assert.equal(slots[2].isBooked, false); // 10:00 - 11:00
  });

  it("agrees with desk semantics and does not invent a price on a gap or overlap", () => {
    const adjacent = calendarService.buildCalendarSlotGrid({
      openTime: "10:00:00",
      closeTime: "22:00:00",
      bookings: [],
      pricingRows: [
        { start_time: "10:00:00", end_time: "18:00:00", price: 500 },
        { start_time: "18:00:00", end_time: "22:00:00", price: 800 },
      ],
    });
    assert.equal(adjacent.find((s) => s.startTime === "17:00").price, 500);
    assert.equal(adjacent.find((s) => s.startTime === "18:00").price, 800);

    const gap = calendarService.buildCalendarSlotGrid({
      openTime: "06:00:00",
      closeTime: "22:00:00",
      bookings: [],
      pricingRows: [{ start_time: "06:00:00", end_time: "12:00:00", price: 400 }],
    });
    assert.equal(gap.find((s) => s.startTime === "17:00").price, null);

    const overlap = calendarService.buildCalendarSlotGrid({
      openTime: "06:00:00",
      closeTime: "22:00:00",
      bookings: [],
      pricingRows: [
        { start_time: "06:00:00", end_time: "22:00:00", price: 500 },
        { start_time: "18:00:00", end_time: "22:00:00", price: 800 },
      ],
    });
    assert.equal(overlap.find((s) => s.startTime === "18:00").price, null);
  });

  it("handles null open/close times gracefully", () => {
    const slots = calendarService.buildCalendarSlotGrid({
      openTime: null,
      closeTime: null,
    });
    assert.deepEqual(slots, []);
  });
});

describe("getCalendarSlots validation", () => {
  it("returns empty array for invalid date formats without executing query", async () => {
    assert.deepEqual(await calendarService.getCalendarSlots(1, "invalid-date"), []);
    assert.deepEqual(await calendarService.getCalendarSlots(1, ""), []);
    assert.deepEqual(await calendarService.getCalendarSlots(null, "2026-10-25"), []);
  });
});

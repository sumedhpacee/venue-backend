import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveBookingPrice } from "./venue-booking-price.js";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const bookingService = await import("./venue-bookings.service.js");
const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "venue-bookings.service.js"), "utf8");

describe("formatVenueBookingRow", () => {
  it("returns the facility, booking detail, and allocated payment fields used by VenueOS", () => {
    assert.equal(typeof bookingService.formatVenueBookingRow, "function");

    assert.deepEqual(
      bookingService.formatVenueBookingRow({
        id: "11111111-1111-4111-8111-111111111111",
        booking_date: "2026-10-24",
        start_time: "18:30:00",
        end_time: "20:00:00",
        price: "1200.00",
        status: "checked_in",
        payment_status: "pending",
        paid_amount: "400.00",
        created_at: "2026-10-23T12:00:00.000Z",
        sport_name: "Badminton",
        customer_name: "Synthetic Customer",
        customer_phone: "+910000000000",
        customer_email: "synthetic@example.invalid",
        facility_id: "22222222-2222-4222-8222-222222222222",
        facility_name: "Court 2",
        player_count: 4,
        internal_notes: "Racket rental",
        created_by_staff_name: "Test Staff",
      }),
      {
        id: "11111111-1111-4111-8111-111111111111",
        bookingDate: "2026-10-24",
        startTime: "18:30:00",
        endTime: "20:00:00",
        price: 1200,
        status: "checked_in",
        paymentStatus: "pending",
        paidAmount: 400,
        createdAt: "2026-10-23T12:00:00.000Z",
        sportName: "Badminton",
        customerName: "Synthetic Customer",
        customerPhone: "+910000000000",
        customerEmail: "synthetic@example.invalid",
        facilityId: "22222222-2222-4222-8222-222222222222",
        facilityName: "Court 2",
        playerCount: 4,
        internalNotes: "Racket rental",
        createdByStaffName: "Test Staff",
      },
    );
  });
});

describe("getBookingById and cancelVenueBooking validation", () => {
  it("returns null for malformed booking IDs without executing a query", async () => {
    assert.equal(await bookingService.getBookingById("invalid-id", 1), null);
    assert.equal(await bookingService.getBookingById("", 1), null);
    assert.equal(await bookingService.getBookingById(null, 1), null);
  });

  it("returns false for malformed booking IDs on cancel without executing a query", async () => {
    assert.equal(await bookingService.cancelVenueBooking("not-a-uuid", 1), false);
    assert.equal(await bookingService.cancelVenueBooking(undefined, 1), false);
    assert.equal(await bookingService.cancelVenueBooking("12345", 1), false);
  });
});

describe("desk booking price uses the canonical resolver", () => {
  it("charges the unique window containing start and rejects misses", () => {
    const windows = [
      { startTime: "10:00", endTime: "18:00", price: 500 },
      { startTime: "18:00", endTime: "22:00", price: 800 },
    ];
    const hours = { venueOpenTime: "06:00", venueCloseTime: "22:00" };
    assert.equal(resolveBookingPrice({ startTime: "10:00", pricingWindows: windows, ...hours }).price, 500);
    assert.equal(resolveBookingPrice({ startTime: "18:00", pricingWindows: windows, ...hours }).price, 800);
    assert.equal(resolveBookingPrice({ startTime: "09:00", pricingWindows: [], ...hours }).code, "NO_WINDOWS");
    assert.equal(
      resolveBookingPrice({ startTime: "09:00", pricingWindows: windows, ...hours, facilityBasePrice: 400 }).code,
      "NO_WINDOW",
    );
  });

  it("createDeskBooking source never falls back to ₹500 or facility base_price", () => {
    assert.match(src, /resolveBookingPrice/);
    assert.match(src, /throwIfPriceRejected/);
    assert.doesNotMatch(src, /return 500/);
    assert.doesNotMatch(src, /facilityBasePrice/);
    assert.doesNotMatch(src, /venues\[0\]/);
    assert.match(src, /WHERE venue_id = \$\{venueId\}/);
  });
});

describe("createDeskBooking input validation", () => {
  it("rejects missing bookingDate, startTime, or endTime with 400", async () => {
    await assert.rejects(
      () => bookingService.createDeskBooking(1, "staff-1", { startTime: "10:00", endTime: "11:00" }),
      (err) => err.status === 400 && err.message.includes("bookingDate"),
    );
    await assert.rejects(
      () => bookingService.createDeskBooking(1, "staff-1", { bookingDate: "2026-10-25", endTime: "11:00" }),
      (err) => err.status === 400 && err.message.includes("startTime"),
    );
    await assert.rejects(
      () => bookingService.createDeskBooking(1, "staff-1", { bookingDate: "2026-10-25", startTime: "10:00" }),
      (err) => err.status === 400 && err.message.includes("endTime"),
    );
  });

  it("rejects endTime earlier than or equal to startTime with 400", async () => {
    await assert.rejects(
      () => bookingService.createDeskBooking(1, "staff-1", {
        bookingDate: "2026-10-25",
        startTime: "11:00",
        endTime: "10:00",
      }),
      (err) => err.status === 400 && err.message.includes("endTime must be after startTime"),
    );
    await assert.rejects(
      () => bookingService.createDeskBooking(1, "staff-1", {
        bookingDate: "2026-10-25",
        startTime: "10:00",
        endTime: "10:00",
      }),
      (err) => err.status === 400 && err.message.includes("endTime must be after startTime"),
    );
  });
});

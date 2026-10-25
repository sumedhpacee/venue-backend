import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEW_VENUE_DB_URL ||= "postgres://postgres:postgres@localhost:5455/venueos_test";

const bookingService = await import("./venue-bookings.service.js");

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

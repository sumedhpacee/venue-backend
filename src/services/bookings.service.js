import { sql } from "../config/db.js";

export const createBooking = async ({
  userId,
  venueId,
  sportId,
  bookingDate,
  startTime,
  endTime,
}) => {
  if (startTime >= endTime) {
    throw new Error("End time must be after start time");
  }

  const sportCheck = await sql`
    SELECT 1 FROM venue_sports WHERE venue_id = ${venueId} AND sport_id = ${sportId} LIMIT 1
  `;
  if (sportCheck.length === 0) {
    throw new Error("SPORT_NOT_AVAILABLE");
  }

  const priceRows = await sql`
    SELECT price FROM venue_pricing
    WHERE venue_id = ${venueId}
      AND ${startTime}::time >= start_time
      AND ${startTime}::time < end_time
    ORDER BY start_time ASC
    LIMIT 1
  `;

  const price = priceRows[0]?.price;
  if (price == null) {
    throw new Error("No pricing available for this venue at the selected time");
  }

  const rows = await sql`
    INSERT INTO bookings (user_id, venue_id, sport_id, booking_date, start_time, end_time, price)
    VALUES (
      ${userId},
      ${venueId},
      ${sportId},
      ${bookingDate},
      ${startTime}::time,
      ${endTime}::time,
      ${price}
    )
    RETURNING id
  `;

  return { id: rows[0].id, status: "Booking Confirmed Successfully" };
};

// Shared by getMyBookings and getBookingById so the list and single-booking
// response shapes can't drift apart from each other.
const mapBookingRow = (r) => ({
  id: r.id,
  bookingDate: r.booking_date,
  startTime: r.start_time,
  endTime: r.end_time,
  price: Number(r.price),
  status: r.status,
  paymentStatus: r.payment_status,
  createdAt: r.created_at,
  venueName: r.venue_name,
  venueAddress: r.venue_address,
  sportName: r.sport_name,
});

export const getMyBookings = async (userId) => {
  const rows = await sql`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.payment_status,
      b.created_at,
      v.name    AS venue_name,
      v.address AS venue_address,
      s.name    AS sport_name
    FROM bookings b
    JOIN venues v ON v.id = b.venue_id
    JOIN sports s ON s.id = b.sport_id
    WHERE b.user_id = ${userId}
    ORDER BY b.booking_date DESC, b.start_time DESC
  `;

  return rows.map(mapBookingRow);
};

/**
 * Single booking, ownership-scoped — same 404-for-not-found-or-not-yours
 * pattern as the rest of this file (no separate 403; see cancelBooking).
 */
export const getBookingById = async (bookingId, userId) => {
  const rows = await sql`
    SELECT
      b.id,
      b.booking_date,
      b.start_time,
      b.end_time,
      b.price,
      b.status,
      b.payment_status,
      b.created_at,
      v.name    AS venue_name,
      v.address AS venue_address,
      s.name    AS sport_name
    FROM bookings b
    JOIN venues v ON v.id = b.venue_id
    JOIN sports s ON s.id = b.sport_id
    WHERE b.id = ${bookingId} AND b.user_id = ${userId}
  `;

  return rows[0] ? mapBookingRow(rows[0]) : null;
};

export const cancelBooking = async (bookingId, userId) => {
  const rows = await sql`
    UPDATE bookings
    SET status = 'cancelled', updated_at = NOW()
    WHERE id = ${bookingId} AND user_id = ${userId}
    RETURNING *
  `;
  if (!rows[0]) return null;
  return { status: "Booking Cancelled Successfully" };
};

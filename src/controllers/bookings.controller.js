import { createBooking, cancelBooking, getMyBookings } from "../services/bookings.service.js";

export const postBooking = async (req, res) => {
  try {
    const { userId, venueId, sportId, bookingDate, startTime, endTime } = req.body;

    if (!userId || !venueId || !sportId || !bookingDate || !startTime || !endTime) {
      return res.status(400).json({ error: "userId, venueId, sportId, bookingDate, startTime, endTime are required" });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      return res.status(400).json({ error: "bookingDate must be YYYY-MM-DD" });
    }
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      return res.status(400).json({ error: "startTime and endTime must be HH:MM" });
    }

    const booking = await createBooking({
      userId,
      venueId: parseInt(venueId, 10),
      sportId: parseInt(sportId, 10),
      bookingDate,
      startTime,
      endTime,
    });

    return res.status(201).json({ booking });
  } catch (err) {
    if (err.message === "SPORT_NOT_AVAILABLE") {
      return res.status(400).json({ error: "Given sport is not available at this venue" });
    }
    if (err.code === "23505") {
      return res.status(409).json({ error: "This slot is already booked" });
    }
    console.error("Create booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to create booking" });
  }
};

export const getBookings = async (req, res) => {
  try {
    const { user_id } = req.params;
    const bookings = await getMyBookings(user_id);
    return res.json({ bookings });
  } catch (err) {
    console.error("Get bookings error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch bookings" });
  }
};

export const deleteBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const booking = await cancelBooking(id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    return res.json({ booking });
  } catch (err) {
    console.error("Cancel booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to cancel booking" });
  }
};

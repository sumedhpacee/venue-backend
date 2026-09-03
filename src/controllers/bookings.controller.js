import {
  createBooking,
  cancelBooking,
  getMyBookings,
  getBookingById,
} from "../services/bookings.service.js";

const BOOKING_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postBooking = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { venueId, sportId, bookingDate, startTime, endTime } = req.body;

    if (!venueId || !sportId || !bookingDate || !startTime || !endTime) {
      return res
        .status(400)
        .json({ error: "venueId, sportId, bookingDate, startTime, endTime are required" });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
      return res.status(400).json({ error: "bookingDate must be YYYY-MM-DD" });
    }
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      return res.status(400).json({ error: "startTime and endTime must be HH:MM" });
    }
    if (startTime >= endTime) {
      return res.status(400).json({ error: "endTime must be after startTime" });
    }

    const parsedVenueId = parseInt(venueId, 10);
    const parsedSportId = parseInt(sportId, 10);
    if (!Number.isFinite(parsedVenueId) || parsedVenueId < 1) {
      return res.status(400).json({ error: "Invalid venueId" });
    }
    if (!Number.isFinite(parsedSportId) || parsedSportId < 1) {
      return res.status(400).json({ error: "Invalid sportId" });
    }

    const booking = await createBooking({
      userId,
      venueId: parsedVenueId,
      sportId: parsedSportId,
      bookingDate,
      startTime,
      endTime,
    });

    return res.status(201).json({ booking });
  } catch (err) {
    if (err.message === "SPORT_NOT_AVAILABLE") {
      return res.status(400).json({ error: "Given sport is not available at this venue" });
    }
    if (err.message === "No pricing available for this venue at the selected time") {
      return res.status(400).json({ error: err.message });
    }
    if (err.message === "End time must be after start time") {
      return res.status(400).json({ error: err.message });
    }
    if (err.code === "23505") {
      return res.status(409).json({ error: "This slot is already booked" });
    }
    console.error("Create booking error:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};

export const getBookings = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const bookings = await getMyBookings(userId);
    return res.json({ bookings });
  } catch (err) {
    console.error("Get bookings error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch bookings" });
  }
};

export const getBooking = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    if (!BOOKING_ID_RE.test(id)) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const booking = await getBookingById(id, userId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    return res.json({ booking });
  } catch (err) {
    console.error("Get booking error:", err);
    return res.status(500).json({ error: "Failed to fetch booking" });
  }
};

export const deleteBooking = async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    const { id } = req.params;
    if (!BOOKING_ID_RE.test(id)) {
      return res.status(400).json({ error: "Invalid booking ID" });
    }

    const booking = await cancelBooking(id, userId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    return res.json({ booking });
  } catch (err) {
    console.error("Cancel booking error:", err);
    return res.status(500).json({ error: err.message || "Failed to cancel booking" });
  }
};

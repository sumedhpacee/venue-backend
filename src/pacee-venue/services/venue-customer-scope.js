/**
 * Shared VenueOS customer identity checks (user XOR guest).
 */
import { venueDb } from "../../config/db-venue.js";

export const assertExactlyOneCustomer = (userId, guestCustomerId) => {
  const hasUser = !!userId;
  const hasGuest = !!guestCustomerId;
  if (hasUser === hasGuest) {
    throw Object.assign(
      new Error("Exactly one of userId or guestCustomerId is required"),
      { status: 400 }
    );
  }
};

export const assertCustomerInVenue = async (venueId, { userId, guestCustomerId }) => {
  assertExactlyOneCustomer(userId, guestCustomerId);

  if (guestCustomerId) {
    const guest = await venueDb`
      SELECT id FROM guest_customers
      WHERE id = ${guestCustomerId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (!guest[0]) {
      throw Object.assign(new Error("Guest customer not found for this venue"), { status: 400 });
    }
    return { userId: null, guestCustomerId };
  }

  const link = await venueDb`
    SELECT 1 FROM venue_customers
    WHERE venue_id = ${venueId} AND user_id = ${userId}
    LIMIT 1;
  `;
  const booked = await venueDb`
    SELECT 1 FROM bookings
    WHERE venue_id = ${venueId} AND user_id = ${userId}
    LIMIT 1;
  `;
  if (!link[0] && !booked[0]) {
    throw Object.assign(
      new Error("User is not a customer of this venue"),
      { status: 400 }
    );
  }
  return { userId, guestCustomerId: null };
};

export const customerDisplayJoin = () => ({
  // used as documentation; SQL joins are inlined in services
});

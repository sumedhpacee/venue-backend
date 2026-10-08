-- Module: Bookings
-- Fix: a cancelled booking must not permanently occupy its slot.
--
-- 005_bookings.sql created a non-partial UNIQUE constraint on
-- (venue_id, sport_id, booking_date, start_time). Cancellation is a soft
-- delete (status = 'cancelled'), so the cancelled row still satisfies that
-- constraint and the exact slot can never be booked again by anyone.
--
-- Fix: drop the non-partial constraint and replace it with a partial unique
-- index that only applies to non-cancelled bookings, so a cancelled booking
-- frees its slot while still never being hard-deleted.

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS uq_venue_sport_slot;

CREATE UNIQUE INDEX IF NOT EXISTS uq_venue_sport_slot_active
  ON bookings (venue_id, sport_id, booking_date, start_time)
  WHERE status != 'cancelled';

-- To revert manually (this project's migration runner is forward-only,
-- there is no automatic down migration):
--   DROP INDEX IF EXISTS uq_venue_sport_slot_active;
--   ALTER TABLE bookings ADD CONSTRAINT uq_venue_sport_slot
--     UNIQUE (venue_id, sport_id, booking_date, start_time);

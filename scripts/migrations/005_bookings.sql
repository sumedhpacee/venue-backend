-- Module: Bookings
-- Dependency: 002_users, 004_venues, 001_sports

CREATE TABLE IF NOT EXISTS bookings (
  id           UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID           NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  venue_id     INTEGER        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  sport_id     INTEGER        NOT NULL REFERENCES sports(id) ON DELETE RESTRICT,
  booking_date DATE           NOT NULL,
  start_time   TIME           NOT NULL,
  end_time     TIME           NOT NULL,
  price        NUMERIC(10, 2) NOT NULL,
  status       VARCHAR(20)    NOT NULL DEFAULT 'confirmed',
  created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_venue_sport_slot UNIQUE (venue_id, sport_id, booking_date, start_time)
);

CREATE INDEX IF NOT EXISTS idx_bookings_user_id    ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_venue_date ON bookings(venue_id, booking_date);

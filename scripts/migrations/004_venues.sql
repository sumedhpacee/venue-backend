-- Module: Venues
-- Dependency: 001_sports

CREATE TABLE IF NOT EXISTS venues (
  id          SERIAL      PRIMARY KEY,
  name        TEXT        NOT NULL,
  images      TEXT[],
  address     TEXT,
  location    POINT       NOT NULL,
  city        VARCHAR(20) NOT NULL,
  open_time   TIME        NOT NULL,
  close_time  TIME        NOT NULL,
  description TEXT,
  created_at  TIMESTAMP   DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS venue_sports (
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  sport_id INTEGER NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  PRIMARY KEY (venue_id, sport_id)
);

CREATE TABLE IF NOT EXISTS venue_pricing (
  id         SERIAL         PRIMARY KEY,
  venue_id   INTEGER        NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  start_time TIME           NOT NULL,
  end_time   TIME           NOT NULL,
  price      NUMERIC(10, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS venue_feedback (
  id         SERIAL    PRIMARY KEY,
  venue_id   INTEGER   NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  comment    TEXT,
  rating     INTEGER   CONSTRAINT venue_feedback_rating_check CHECK (rating BETWEEN 1 AND 5),
  created_at TIMESTAMP DEFAULT NOW()
);

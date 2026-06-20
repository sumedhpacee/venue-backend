-- Module: Sports (shared lookup table)
-- Dependency: none

CREATE TABLE IF NOT EXISTS sports (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE
);

-- Seed the canonical sport names the client lets users pick (constants/data.js).
-- Idempotent: re-running never duplicates rows. If a client sport is missing here
-- the backend silently drops it during onboarding (it only inserts user_sports for
-- names that exist), which would make a user with only that sport invisible in
-- Discover (the feed requires at least one sport). Keep this list a superset of the
-- client SPORTS list.
INSERT INTO sports (name) VALUES
  ('Badminton'),
  ('Football'),
  ('Basketball'),
  ('Cricket'),
  ('Tennis'),
  ('Table Tennis'),
  ('Swimming'),
  ('Volleyball')
ON CONFLICT (name) DO NOTHING;

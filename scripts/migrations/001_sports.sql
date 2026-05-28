-- Module: Sports (shared lookup table)
-- Dependency: none

CREATE TABLE IF NOT EXISTS sports (
  id   SERIAL PRIMARY KEY,
  name TEXT UNIQUE
);

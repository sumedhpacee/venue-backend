-- VenueOS table smart_pricing_configs. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE smart_pricing_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL UNIQUE REFERENCES venues (id),
  enabled boolean NOT NULL,
  mode text NOT NULL,
  time_based boolean NOT NULL,
  peak_windows text,
  demand_adjustment_pct numeric(5, 2),
  created_at timestamptz,
  updated_at timestamptz
);

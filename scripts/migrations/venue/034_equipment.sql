-- VenueOS table equipment. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  asset_name text,
  category text,
  inventory_type text,
  quantity integer,
  rental_price numeric(10, 2),
  deposit numeric(10, 2),
  condition text,
  last_service_date date,
  notes text,
  created_at timestamptz,
  updated_at timestamptz
);

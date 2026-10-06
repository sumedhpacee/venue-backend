-- VenueOS table maintenance_tasks. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE maintenance_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  facility_id uuid REFERENCES facilities (id),
  equipment_id uuid REFERENCES equipment (id),
  title text,
  priority text,
  status text,
  assigned_to_staff_id uuid REFERENCES staff_accounts (id),
  due_date date,
  description text,
  created_at timestamptz,
  updated_at timestamptz
);

-- VenueOS table equipment_issues. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE equipment_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES equipment (id),
  issued_to_staff_id uuid REFERENCES staff_accounts (id),
  quantity integer,
  notes text,
  issued_at timestamptz,
  returned_at timestamptz
);

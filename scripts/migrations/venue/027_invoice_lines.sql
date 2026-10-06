-- VenueOS table invoice_lines. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices (id),
  description text NOT NULL,
  quantity numeric(10, 2) NOT NULL,
  rate numeric(10, 2) NOT NULL,
  tax_rate numeric(5, 2),
  discount_amount numeric(10, 2),
  created_at timestamptz
);

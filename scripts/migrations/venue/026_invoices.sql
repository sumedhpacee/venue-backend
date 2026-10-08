-- VenueOS table invoices. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  user_id uuid REFERENCES users (id),
  guest_customer_id uuid REFERENCES guest_customers (id),
  invoice_number text,
  invoice_type text,
  customer_name text,
  company_name text,
  description text,
  amount numeric(10, 2),
  gst_amount numeric(10, 2),
  customer_gstin text,
  customer_phone text,
  customer_email text,
  status text,
  invoice_date date,
  created_at timestamptz,
  updated_at timestamptz
);

-- Module: Payments
-- Dependency: 005_bookings

CREATE TABLE IF NOT EXISTS payments (
  id                   UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id           UUID           NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  razorpay_order_id    VARCHAR(64)    NOT NULL,
  razorpay_payment_id  VARCHAR(64),
  razorpay_signature   TEXT,
  amount               NUMERIC(10, 2) NOT NULL, -- rupees, matches bookings.price convention; converted to paise only at the Razorpay API boundary
  currency             VARCHAR(3)     NOT NULL DEFAULT 'INR',
  status               VARCHAR(20)    NOT NULL DEFAULT 'created', -- created | paid | failed
  created_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_booking_id ON payments(booking_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_razorpay_order_id ON payments(razorpay_order_id);

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'; -- pending | paid | failed

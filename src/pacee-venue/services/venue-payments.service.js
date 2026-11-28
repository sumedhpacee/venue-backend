/**
 * ============================================================
 * VenueOS — Refunds & Payments Service
 * ============================================================
 *
 * refunds.booking_id is NOT NULL (migration 024).
 * createVenuePayment writes payment_allocations and syncs bookings.payment_status.
 */

import { venueDb } from "../../config/db-venue.js";

/**
 * Derive booking payment_status from SUM(paid allocations) vs bookings.price.
 * Uses pending | partial | paid (VARCHAR(20); UI maps partial via paidAmount too).
 */
export const syncBookingPaymentStatus = async (bookingId, venueId) => {
  const rows = await venueDb`
    SELECT
      b.price::numeric AS price,
      COALESCE((
        SELECT SUM(pa.amount)::numeric
        FROM payment_allocations pa
        JOIN payments p ON p.id = pa.payment_id
        WHERE pa.booking_id = b.id
          AND p.status = 'paid'
      ), 0) AS paid_amount
    FROM bookings b
    WHERE b.id = ${bookingId} AND b.venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) return null;
  const price = Number(rows[0].price);
  const paid = Number(rows[0].paid_amount);
  let paymentStatus = "pending";
  if (price > 0 && paid >= price) paymentStatus = "paid";
  else if (paid > 0) paymentStatus = "partial";

  await venueDb`
    UPDATE bookings
    SET payment_status = ${paymentStatus}
    WHERE id = ${bookingId} AND venue_id = ${venueId};
  `;
  return { price, paidAmount: paid, paymentStatus };
};

export const formatVenuePayment = (r) => {
  let paymentMethod = null;
  if (r.notes && typeof r.notes === "string") {
    const m = r.notes.match(/\[(?:.*Method:\s*([^|\]]+))?[^\]]*\]/);
    if (m && m[1]) paymentMethod = m[1].trim();
  }
  return {
    id:                   r.id,
    bookingId:            r.booking_id,
    amount:               Number(r.amount),
    status:               r.status,
    createdAt:            r.created_at,
    reconciliationStatus: r.reconciliation_status ?? null,
    collectedByStaffId:   r.collected_by_staff_id ?? null,
    paymentMethod:        paymentMethod ?? (r.payment_method ?? null),
    customerName:         r.customer_name ?? null,
    proofReference:       r.proof_reference ?? null,
    notes:                r.notes ?? null,
  };
};

const getPaymentRowForVenue = async (paymentId, venueId) => {
  const rows = await venueDb`
    SELECT
      p.id, p.booking_id, p.amount, p.status, p.created_at,
      pd.reconciliation_status, pd.collected_by_staff_id,
      pd.proof_reference, pd.notes,
      u.display_name AS customer_name
    FROM   payments p
    JOIN   bookings b ON b.id = p.booking_id
    LEFT JOIN users u ON u.id = b.user_id
    LEFT JOIN payment_details pd ON pd.payment_id = p.id
    WHERE  p.id = ${paymentId} AND b.venue_id = ${venueId}
    LIMIT  1;
  `;
  return rows[0] ?? null;
};

export const listVenuePayments = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      p.id, p.booking_id, p.amount, p.status, p.created_at,
      pd.reconciliation_status, pd.collected_by_staff_id,
      pd.proof_reference, pd.notes,
      u.display_name AS customer_name
    FROM   payments p
    JOIN   bookings b ON b.id = p.booking_id
    LEFT JOIN users u ON u.id = b.user_id
    LEFT JOIN payment_details pd ON pd.payment_id = p.id
    WHERE  b.venue_id = ${venueId}
    ORDER  BY p.created_at DESC NULLS LAST
    LIMIT  ${limit} OFFSET ${offset};
  `;
  return rows.map(formatVenuePayment);
};

export const createVenuePayment = async (
  venueId,
  staffAccountId,
  { customerName, bookingId, amount, paymentMethod, reference, notes } = {}
) => {
  const amt = Number(amount);
  if (!amt || amt <= 0) {
    throw Object.assign(new Error("Valid payment amount is required"), { status: 400 });
  }

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!bookingId || !UUID_REGEX.test(String(bookingId).trim())) {
    throw Object.assign(new Error("A valid bookingId belonging to this venue is required"), { status: 400 });
  }

  const bookingRows = await venueDb`
    SELECT
      b.id, b.venue_id, b.user_id, b.price::numeric AS price,
      COALESCE((
        SELECT SUM(pa.amount)::numeric
        FROM payment_allocations pa
        JOIN payments p ON p.id = pa.payment_id
        WHERE pa.booking_id = b.id AND p.status = 'paid'
      ), 0) AS paid_amount
    FROM bookings b
    WHERE b.id = ${bookingId} AND b.venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!bookingRows[0]) {
    throw Object.assign(new Error("Booking not found for this venue"), { status: 404 });
  }

  const bookingPrice = Number(bookingRows[0].price);
  const alreadyPaid = Number(bookingRows[0].paid_amount);
  const remaining = Math.max(0, bookingPrice - alreadyPaid);
  if (amt > remaining + 1e-9) {
    throw Object.assign(
      new Error(`Payment amount (${amt}) exceeds remaining balance (${remaining}) for this booking`),
      { status: 400 },
    );
  }

  const orderId = `desk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const ref = reference || `REF-${Date.now()}`;

  let combinedNotes = notes || null;
  const metaNotes = [];
  if (paymentMethod) metaNotes.push(`Method: ${paymentMethod}`);
  if (customerName) metaNotes.push(`Customer: ${customerName}`);
  if (metaNotes.length > 0) {
    combinedNotes = notes ? `[${metaNotes.join(" | ")}] ${notes}` : `[${metaNotes.join(" | ")}]`;
  }

  const insertPayment = venueDb`
    INSERT INTO payments (
      booking_id, razorpay_order_id, razorpay_payment_id,
      amount, currency, status, created_at, updated_at
    )
    VALUES (
      ${bookingId},
      ${orderId},
      ${ref},
      ${amt},
      'INR',
      'paid',
      NOW(), NOW()
    )
    RETURNING id, booking_id, amount, status, created_at;
  `;

  let payment;
  if (typeof venueDb.transaction === "function") {
    const paymentResults = await insertPayment;
    payment = paymentResults[0];
  } else {
    const rows = await insertPayment;
    payment = rows[0];
  }

  await venueDb`
    INSERT INTO payment_details (
      payment_id, collected_by_staff_id, reconciliation_status,
      proof_reference, notes, reconciled_at
    )
    VALUES (
      ${payment.id},
      ${staffAccountId || null},
      'Pending review',
      ${ref},
      ${combinedNotes},
      NOW()
    )
    ON CONFLICT (payment_id) DO UPDATE SET
      proof_reference = EXCLUDED.proof_reference,
      notes           = EXCLUDED.notes;
  `;

  await venueDb`
    INSERT INTO payment_allocations (payment_id, booking_id, amount, created_at)
    VALUES (${payment.id}, ${bookingId}, ${amt}, NOW());
  `;

  await syncBookingPaymentStatus(bookingId, venueId);

  return {
    id: payment.id,
    bookingId: payment.booking_id,
    amount: Number(payment.amount),
    status: payment.status,
    createdAt: payment.created_at,
    reconciliationStatus: 'Pending review',
    collectedByStaffId: staffAccountId || null,
    paymentMethod: paymentMethod || 'UPI',
    customerName: customerName || 'Customer',
    proofReference: ref,
    notes: combinedNotes,
  };
};

export const getPayment = async (paymentId, venueId) => {
  const row = await getPaymentRowForVenue(paymentId, venueId);
  if (!row) return null;
  return {
    ...formatVenuePayment(row),
    proofReference: row.proof_reference ?? null,
    notes:          row.notes ?? null,
  };
};

export const upsertPaymentDetails = async (
  paymentId,
  venueId,
  staffAccountId,
  { reconciliationStatus, proofReference, notes } = {}
) => {
  const payment = await getPaymentRowForVenue(paymentId, venueId);
  if (!payment) {
    throw Object.assign(new Error("Payment not found"), { status: 404 });
  }

  await venueDb`
    INSERT INTO payment_details (
      payment_id, collected_by_staff_id, reconciliation_status,
      proof_reference, notes, reconciled_at
    )
    VALUES (
      ${paymentId},
      ${staffAccountId},
      ${reconciliationStatus ?? null},
      ${proofReference ?? null},
      ${notes ?? null},
      ${reconciliationStatus != null && reconciliationStatus !== "" ? venueDb`NOW()` : null}
    )
    ON CONFLICT (payment_id) DO UPDATE SET
      collected_by_staff_id = COALESCE(EXCLUDED.collected_by_staff_id, payment_details.collected_by_staff_id),
      reconciliation_status = COALESCE(EXCLUDED.reconciliation_status, payment_details.reconciliation_status),
      proof_reference       = COALESCE(EXCLUDED.proof_reference, payment_details.proof_reference),
      notes                 = COALESCE(EXCLUDED.notes, payment_details.notes),
      reconciled_at         = CASE
        WHEN EXCLUDED.reconciliation_status IS NOT NULL THEN NOW()
        ELSE payment_details.reconciled_at
      END;
  `;

  return getPayment(paymentId, venueId);
};

export const allocatePayment = async (paymentId, venueId, { bookingId, amount }) => {
  const allocAmount = Number(amount);
  if (!Number.isFinite(allocAmount) || allocAmount <= 0) {
    throw Object.assign(new Error("Allocation amount must be positive."), { status: 400 });
  }
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!bookingId || !UUID_REGEX.test(String(bookingId).trim())) {
    throw Object.assign(new Error("Valid bookingId is required"), { status: 400 });
  }

  const paymentRows = await venueDb`
    SELECT p.id, p.booking_id, p.amount
    FROM   payments p
    JOIN   bookings b ON b.id = p.booking_id
    WHERE  p.id = ${paymentId} AND b.venue_id = ${venueId}
    LIMIT  1;
  `;
  if (!paymentRows[0]) {
    throw Object.assign(new Error("Payment not found"), { status: 404 });
  }
  const payment = paymentRows[0];

  if (String(bookingId) !== String(payment.booking_id)) {
    throw Object.assign(
      new Error("Allocation booking must match the payment booking."),
      { status: 422 }
    );
  }

  const booking = await venueDb`
    SELECT id FROM bookings
    WHERE id = ${bookingId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!booking[0]) {
    throw Object.assign(new Error("Booking not found for this venue."), { status: 404 });
  }

  const sumRows = await venueDb`
    SELECT COALESCE(SUM(amount), 0)::numeric AS total
    FROM   payment_allocations
    WHERE  payment_id = ${paymentId};
  `;
  const existingTotal = Number(sumRows[0].total);
  const paymentAmount = Number(payment.amount);
  if (existingTotal + allocAmount > paymentAmount) {
    throw Object.assign(
      new Error(
        `Total allocations (${existingTotal + allocAmount}) cannot exceed payment amount (${paymentAmount}).`
      ),
      { status: 422 }
    );
  }

  const insertQuery = venueDb`
    INSERT INTO payment_allocations (payment_id, booking_id, amount, created_at)
    VALUES (${paymentId}, ${bookingId}, ${allocAmount}, NOW())
    RETURNING id, payment_id, booking_id, amount, created_at;
  `;

  let inserted;
  if (typeof venueDb.transaction === "function") {
    const results = await venueDb.transaction([insertQuery]);
    inserted = results[0][0];
  } else {
    const rows = await insertQuery;
    inserted = rows[0];
  }

  await syncBookingPaymentStatus(bookingId, venueId);

  return {
    id:        inserted.id,
    paymentId: inserted.payment_id,
    bookingId: inserted.booking_id,
    amount:    Number(inserted.amount),
    createdAt: inserted.created_at,
  };
};

export const listPaymentAllocations = async (paymentId, venueId) => {
  const payment = await getPaymentRowForVenue(paymentId, venueId);
  if (!payment) return null;

  const rows = await venueDb`
    SELECT id, payment_id, booking_id, amount, created_at
    FROM   payment_allocations
    WHERE  payment_id = ${paymentId}
    ORDER  BY created_at ASC NULLS LAST, id ASC;
  `;
  return rows.map((r) => ({
    id:        r.id,
    paymentId: r.payment_id,
    bookingId: r.booking_id,
    amount:    Number(r.amount),
    createdAt: r.created_at,
  }));
};

export const listVenueRefunds = async (venueId) => {
  const rows = await venueDb`
    SELECT
      r.id, r.payment_id, r.booking_id, r.amount, r.status, r.reason, r.created_at
    FROM   refunds r
    JOIN   bookings b ON b.id = r.booking_id
    WHERE  b.venue_id = ${venueId}
    ORDER  BY r.created_at DESC NULLS LAST;
  `;
  return rows.map((r) => ({
    id:        r.id,
    paymentId: r.payment_id,
    bookingId: r.booking_id,
    amount:    Number(r.amount),
    status:    r.status,
    reason:    r.reason,
    createdAt: r.created_at,
  }));
};

export const listBookingPayments = async (bookingId, venueId) => {
  const booking = await venueDb`
    SELECT id, booking_date, start_time FROM bookings
    WHERE id = ${bookingId} AND venue_id = ${venueId} LIMIT 1;
  `;
  if (!booking[0]) return null;

  const rows = await venueDb`
    SELECT id, amount, status, razorpay_order_id, created_at
    FROM   payments
    WHERE  booking_id = ${bookingId}
    ORDER  BY created_at DESC;
  `;
  return rows.map((r) => ({
    id:              r.id,
    amount:          Number(r.amount),
    status:          r.status,
    razorpayOrderId: r.razorpay_order_id,
    createdAt:       r.created_at,
  }));
};

export const requestRefund = async (bookingId, venueId, amount, reason) => {
  const refundAmount = Number(amount);
  if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
    throw Object.assign(new Error("Refund amount must be positive."), { status: 400 });
  }

  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!bookingId || !UUID_REGEX.test(String(bookingId).trim())) {
    throw Object.assign(new Error("Valid bookingId is required"), { status: 400 });
  }

  const bookingRows = await venueDb`
    SELECT id, booking_date, start_time, status
    FROM   bookings
    WHERE  id = ${bookingId} AND venue_id = ${venueId}
    LIMIT  1;
  `;
  if (!bookingRows[0]) {
    throw Object.assign(new Error("Booking not found"), { status: 404 });
  }
  const booking = bookingRows[0];

  const utilizationAt = new Date(`${booking.booking_date}T${booking.start_time}`);
  const now           = new Date();
  const hoursUntil    = (utilizationAt - now) / 3_600_000;
  if (hoursUntil < 24) {
    throw Object.assign(
      new Error("Refunds are only allowed at least 24 hours before the booking start time."),
      { status: 422 }
    );
  }

  const paidPayments = await venueDb`
    SELECT id, amount FROM payments
    WHERE  booking_id = ${bookingId} AND status = 'paid'
    ORDER  BY created_at DESC LIMIT 1;
  `;
  if (!paidPayments[0]) {
    throw Object.assign(new Error("No paid payment found for this booking."), { status: 422 });
  }
  const paidPayment  = paidPayments[0];
  const paidAmount   = Number(paidPayment.amount);

  const existingRefunds = await venueDb`
    SELECT COALESCE(SUM(amount), 0)::numeric AS total
    FROM   refunds
    WHERE  payment_id = ${paidPayment.id};
  `;
  const alreadyRefunded = Number(existingRefunds[0].total);
  if (refundAmount + alreadyRefunded > paidAmount) {
    throw Object.assign(
      new Error(`Total refunds (${refundAmount + alreadyRefunded}) cannot exceed paid amount (${paidAmount}).`),
      { status: 422 }
    );
  }

  const rows = await venueDb`
    INSERT INTO refunds (payment_id, booking_id, amount, reason, status, created_at, updated_at)
    VALUES (
      ${paidPayment.id},
      ${bookingId},
      ${refundAmount},
      ${reason ?? null},
      'requested',
      NOW(),
      NOW()
    )
    RETURNING id, payment_id, booking_id, amount, status, reason, created_at;
  `;
  const r = rows[0];
  return {
    id:        r.id,
    paymentId: r.payment_id,
    bookingId: r.booking_id,
    amount:    Number(r.amount),
    status:    r.status,
    reason:    r.reason,
    createdAt: r.created_at,
  };
};

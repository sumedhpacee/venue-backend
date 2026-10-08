/**
 * ============================================================
 * VenueOS — Invoices Service (Rule 19)
 * ============================================================
 *
 * Columns match migrations 026/027:
 *   invoices.amount  (not total_amount)
 *   invoice_lines.rate (not unit_price / total)
 */

import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const INVOICE_VOID = "void";


export const listInvoices = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      i.id, i.user_id, i.guest_customer_id,
      i.amount, i.status, i.created_at,
      u.display_name AS user_name,
      gc.name        AS guest_name
    FROM   invoices i
    LEFT JOIN users          u  ON u.id  = i.user_id
    LEFT JOIN guest_customers gc ON gc.id = i.guest_customer_id
    WHERE  i.venue_id = ${venueId}
    ORDER  BY i.created_at DESC NULLS LAST
    LIMIT  ${limit} OFFSET ${offset};
  `;
  return rows.map(formatInvoice);
};

export const getInvoice = async (invoiceId, venueId) => {
  const rows = await venueDb`
    SELECT
      i.id, i.user_id, i.guest_customer_id,
      i.amount, i.status, i.created_at,
      u.display_name AS user_name,
      gc.name        AS guest_name
    FROM   invoices i
    LEFT JOIN users          u  ON u.id  = i.user_id
    LEFT JOIN guest_customers gc ON gc.id = i.guest_customer_id
    WHERE  i.id = ${invoiceId} AND i.venue_id = ${venueId}
    LIMIT  1;
  `;
  if (!rows[0]) return null;

  const lines = await venueDb`
    SELECT id, description, rate, quantity,
           (rate * quantity) AS line_total
    FROM   invoice_lines
    WHERE  invoice_id = ${invoiceId}
    ORDER  BY created_at ASC NULLS LAST, id ASC;
  `;
  return {
    ...formatInvoice(rows[0]),
    lines: lines.map((l) => ({
      id:          l.id,
      description: l.description,
      unitPrice:   Number(l.rate),
      quantity:    Number(l.quantity),
      total:       Number(l.line_total),
    })),
  };
};

/**
 * Creates an invoice with lines.
 * Exactly one of userId or guestCustomerId must be provided.
 * Customer IDs are validated against this venue where applicable.
 */
export const createInvoice = async (venueId, { userId, guestCustomerId, lines = [] }) => {
  const hasUser  = !!userId;
  const hasGuest = !!guestCustomerId;
  if (hasUser === hasGuest) {
    throw Object.assign(
      new Error("Invoice must have exactly one of user_id or guest_customer_id, not both and not neither."),
      { status: 400 }
    );
  }

  if (hasGuest) {
    const guest = await venueDb`
      SELECT id FROM guest_customers
      WHERE id = ${guestCustomerId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (!guest[0]) {
      throw Object.assign(new Error("Guest customer not found for this venue."), { status: 400 });
    }
  }

  if (hasUser) {
    const link = await venueDb`
      SELECT 1 FROM venue_customers
      WHERE venue_id = ${venueId} AND user_id = ${userId}
      LIMIT 1;
    `;
    const booked = await venueDb`
      SELECT 1 FROM bookings
      WHERE venue_id = ${venueId} AND user_id = ${userId}
      LIMIT 1;
    `;
    if (!link[0] && !booked[0]) {
      throw Object.assign(new Error("User is not a customer of this venue."), { status: 400 });
    }
  }

  const total = lines.reduce(
    (sum, l) => sum + Number(l.unitPrice ?? l.rate ?? 0) * Number(l.quantity || 1),
    0
  );

  const invRows = await venueDb`
    INSERT INTO invoices (venue_id, user_id, guest_customer_id, amount, status, created_at, updated_at)
    VALUES (
      ${venueId},
      ${userId           ?? null},
      ${guestCustomerId  ?? null},
      ${total},
      'draft',
      NOW(),
      NOW()
    )
    RETURNING id, user_id, guest_customer_id, amount, status, created_at;
  `;
  const invoice = invRows[0];

  for (const line of lines) {
    const qty   = Number(line.quantity ?? 1);
    const price = Number(line.unitPrice ?? line.rate ?? 0);
    await venueDb`
      INSERT INTO invoice_lines (invoice_id, description, rate, quantity, created_at)
      VALUES (${invoice.id}, ${line.description ?? ""}, ${price}, ${qty}, NOW());
    `;
  }

  return getInvoice(invoice.id, venueId);
};

export const updateInvoice = async (invoiceId, venueId, patch = {}) => {
  const existing = await venueDb`
    SELECT id, status FROM invoices
    WHERE id = ${invoiceId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Invoice not found"), { status: 404 });
  }
  if (existing[0].status === INVOICE_VOID) {
    throw Object.assign(new Error("Void invoices cannot be updated."), { status: 409 });
  }

  const {
    status,
    description,
    customerName,
    companyName,
    invoiceNumber,
    invoiceType,
    gstAmount,
    customerGstin,
    customerPhone,
    customerEmail,
    invoiceDate,
  } = patch;

  await venueDb`
    UPDATE invoices SET
      status          = COALESCE(${status          !== undefined ? status          : null}, status),
      description     = COALESCE(${description     !== undefined ? description     : null}, description),
      customer_name   = COALESCE(${customerName    !== undefined ? customerName    : null}, customer_name),
      company_name    = COALESCE(${companyName     !== undefined ? companyName     : null}, company_name),
      invoice_number  = COALESCE(${invoiceNumber   !== undefined ? invoiceNumber   : null}, invoice_number),
      invoice_type    = COALESCE(${invoiceType     !== undefined ? invoiceType     : null}, invoice_type),
      gst_amount      = COALESCE(${gstAmount       !== undefined ? Number(gstAmount) : null}, gst_amount),
      customer_gstin  = COALESCE(${customerGstin   !== undefined ? customerGstin   : null}, customer_gstin),
      customer_phone  = COALESCE(${customerPhone   !== undefined ? customerPhone   : null}, customer_phone),
      customer_email  = COALESCE(${customerEmail   !== undefined ? customerEmail   : null}, customer_email),
      invoice_date    = COALESCE(${invoiceDate     !== undefined ? invoiceDate     : null}, invoice_date),
      updated_at      = NOW()
    WHERE id = ${invoiceId} AND venue_id = ${venueId};
  `;

  return getInvoice(invoiceId, venueId);
};

export const voidInvoice = async (invoiceId, venueId, access) => {
  const existing = await venueDb`
    SELECT id, status FROM invoices
    WHERE id = ${invoiceId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Invoice not found"), { status: 404 });
  }
  if (existing[0].status === INVOICE_VOID) {
    throw Object.assign(new Error("Invoice is already void."), { status: 409 });
  }

  await venueDb`
    UPDATE invoices
    SET status = ${INVOICE_VOID}, updated_at = NOW()
    WHERE id = ${invoiceId} AND venue_id = ${venueId};
  `;

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action:         "invoice.voided",
      targetType:     "invoice",
      targetId:       invoiceId,
    });
  }

  return getInvoice(invoiceId, venueId);
};

const formatInvoice = (r) => ({
  id:              r.id,
  userId:          r.user_id,
  guestCustomerId: r.guest_customer_id,
  customerName:    r.user_name || r.guest_name || "Unknown",
  totalAmount:     Number(r.amount ?? 0),
  status:          r.status,
  createdAt:       r.created_at,
});

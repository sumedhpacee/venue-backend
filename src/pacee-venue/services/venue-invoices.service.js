/**
 * ============================================================
 * VenueOS — Invoices Service (Rule 19)
 * ============================================================
 *
 * Business rules:
 *  - Every invoice must have EXACTLY ONE of: user_id or guest_customer_id
 *  - Never both, never neither (enforced at DB level by CHECK constraint)
 *  - Invoice lines are children of invoices
 *  - No hard deletes of invoices (historical records)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// listInvoices
// ─────────────────────────────────────────────────────────────
export const listInvoices = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      i.id, i.user_id, i.guest_customer_id,
      i.total_amount, i.status, i.created_at,
      u.display_name AS user_name,
      gc.name        AS guest_name
    FROM   invoices i
    LEFT JOIN users          u  ON u.id  = i.user_id
    LEFT JOIN guest_customers gc ON gc.id = i.guest_customer_id
    WHERE  i.venue_id = ${venueId}
    ORDER  BY i.created_at DESC
    LIMIT  ${limit} OFFSET ${offset};
  `;
  return rows.map(formatInvoice);
};

// ─────────────────────────────────────────────────────────────
// getInvoice
// ─────────────────────────────────────────────────────────────
export const getInvoice = async (invoiceId, venueId) => {
  const rows = await venueDb`
    SELECT
      i.id, i.user_id, i.guest_customer_id,
      i.total_amount, i.status, i.created_at,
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
    SELECT id, description, unit_price, quantity, total
    FROM   invoice_lines
    WHERE  invoice_id = ${invoiceId}
    ORDER  BY id ASC;
  `;
  return { ...formatInvoice(rows[0]), lines };
};

// ─────────────────────────────────────────────────────────────
// createInvoice
// ─────────────────────────────────────────────────────────────
/**
 * Creates an invoice with lines.
 * Exactly one of userId or guestCustomerId must be provided.
 */
export const createInvoice = async (venueId, { userId, guestCustomerId, lines = [] }) => {
  // XOR validation (Rule 19)
  const hasUser  = !!userId;
  const hasGuest = !!guestCustomerId;
  if (hasUser === hasGuest) {
    throw Object.assign(
      new Error("Invoice must have exactly one of user_id or guest_customer_id, not both and not neither."),
      { status: 400 }
    );
  }

  const total = lines.reduce((sum, l) => sum + (Number(l.unitPrice) * Number(l.quantity || 1)), 0);

  const invRows = await venueDb`
    INSERT INTO invoices (venue_id, user_id, guest_customer_id, total_amount, status)
    VALUES (
      ${venueId},
      ${userId           ?? null},
      ${guestCustomerId  ?? null},
      ${total},
      'draft'
    )
    RETURNING id, user_id, guest_customer_id, total_amount, status, created_at;
  `;
  const invoice = invRows[0];

  if (lines.length > 0) {
    for (const line of lines) {
      const qty   = Number(line.quantity ?? 1);
      const price = Number(line.unitPrice);
      await venueDb`
        INSERT INTO invoice_lines (invoice_id, description, unit_price, quantity, total)
        VALUES (${invoice.id}, ${line.description}, ${price}, ${qty}, ${price * qty});
      `;
    }
  }

  return getInvoice(invoice.id, venueId);
};

const formatInvoice = (r) => ({
  id:              r.id,
  userId:          r.user_id,
  guestCustomerId: r.guest_customer_id,
  customerName:    r.user_name || r.guest_name || "Unknown",
  totalAmount:     Number(r.total_amount),
  status:          r.status,
  createdAt:       r.created_at,
});

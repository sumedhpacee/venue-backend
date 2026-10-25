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


export const listInvoices = async (
  venueId,
  { limit = 50, offset = 0 } = {},
  db = venueDb,
) => {
  const [rows, countRows] = await Promise.all([
    db`
    SELECT
      i.id, i.venue_id, i.user_id, i.guest_customer_id,
      i.invoice_number, i.invoice_type, i.customer_name, i.customer_phone, i.customer_gstin,
      i.description, i.amount, i.gst_amount, i.status, i.invoice_date, i.created_at, i.updated_at,
      u.display_name AS user_name,
      u.phone        AS user_phone,
      gc.name        AS guest_name,
      gc.phone       AS guest_phone
    FROM   invoices i
    LEFT JOIN users          u  ON u.id  = i.user_id
    LEFT JOIN guest_customers gc ON gc.id = i.guest_customer_id
    WHERE  i.venue_id = ${venueId}
    ORDER  BY i.created_at DESC NULLS LAST
    LIMIT  ${limit} OFFSET ${offset};
  `,
    db`
      SELECT COUNT(*)::int AS total
      FROM invoices i
      WHERE i.venue_id = ${venueId};
    `,
  ]);
  return {
    invoices: rows.map(formatInvoice),
    total: Number(countRows[0]?.total ?? 0),
  };
};

export const getInvoice = async (invoiceId, venueId) => {
  const rows = await venueDb`
    SELECT
      i.id, i.venue_id, i.user_id, i.guest_customer_id,
      i.invoice_number, i.invoice_type, i.customer_name, i.customer_phone, i.customer_gstin,
      i.description, i.amount, i.gst_amount, i.status, i.invoice_date, i.created_at, i.updated_at,
      u.display_name AS user_name,
      u.phone        AS user_phone,
      gc.name        AS guest_name,
      gc.phone       AS guest_phone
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
 * Creates an invoice with lines, auto-resolving customer and writing audit event.
 */
export const createInvoice = async (venueId, accessOrBody = {}, maybeBody) => {
  const isAccess = accessOrBody && (accessOrBody.staffAccountId || accessOrBody.organisationId);
  const access = isAccess ? accessOrBody : null;
  const body = isAccess ? (maybeBody || {}) : accessOrBody;

  let {
    userId,
    guestCustomerId,
    customerName,
    customer,
    customerPhone,
    phone,
    customerGstin,
    gstin,
    invoiceType,
    type,
    invoiceNumber,
    description,
    status = "issued",
    lines = [],
    amount,
    gstAmount,
  } = body;

  let effectiveUserId = userId || null;
  let effectiveGuestId = guestCustomerId || null;

  // Resilient customer resolution if neither userId nor guestCustomerId is provided
  if (!effectiveUserId && !effectiveGuestId) {
    const targetName = (customerName || customer || "Walk-in Guest").trim();
    const targetPhone = customerPhone || phone || `98${Math.floor(10000000 + Math.random() * 90000000)}`;

    const existingGuest = await venueDb`
      SELECT id FROM guest_customers
      WHERE venue_id = ${venueId} AND LOWER(name) = ${targetName.toLowerCase()}
      LIMIT 1;
    `;
    if (existingGuest[0]) {
      effectiveGuestId = existingGuest[0].id;
    } else {
      const existingUser = await venueDb`
        SELECT id FROM users
        WHERE LOWER(display_name) = ${targetName.toLowerCase()}
        LIMIT 1;
      `;
      if (existingUser[0]) {
        await venueDb`
          INSERT INTO venue_customers (venue_id, user_id, created_at)
          VALUES (${venueId}, ${existingUser[0].id}, NOW())
          ON CONFLICT (venue_id, user_id) DO NOTHING;
        `;
        effectiveUserId = existingUser[0].id;
      } else {
        const newGuest = await venueDb`
          INSERT INTO guest_customers (venue_id, name, phone, status, created_at, updated_at)
          VALUES (${venueId}, ${targetName}, ${targetPhone}, 'active', NOW(), NOW())
          RETURNING id;
        `;
        effectiveGuestId = newGuest[0].id;
      }
    }
  }

  // Calculate totals
  let total = (lines || []).reduce(
    (sum, l) => sum + Number(l.unitPrice ?? l.rate ?? 0) * Number(l.quantity || 1),
    0
  );
  if (total === 0 && amount != null) {
    total = Number(amount);
  }

  const finalGst = gstAmount != null ? Number(gstAmount) : Math.round(total * 0.153);
  const finalInvType = invoiceType || type || "B2C Invoice";
  const finalInvNum = invoiceNumber || `INV-${Date.now().toString().slice(-6)}`;
  const finalDesc = description || (lines[0]?.description ?? "Facility Booking Services");
  const finalStatus = (status || "issued").toLowerCase();

  const invRows = await venueDb`
    INSERT INTO invoices (
      venue_id, user_id, guest_customer_id, invoice_number, invoice_type,
      customer_name, customer_phone, customer_gstin, description,
      amount, gst_amount, status, invoice_date, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${effectiveUserId},
      ${effectiveGuestId},
      ${finalInvNum},
      ${finalInvType},
      ${customerName || customer || "Walk-in Guest"},
      ${customerPhone || phone || null},
      ${customerGstin || gstin || null},
      ${finalDesc},
      ${total},
      ${finalGst},
      ${finalStatus},
      CURRENT_DATE,
      NOW(),
      NOW()
    )
    RETURNING id;
  `;
  const invoiceId = invRows[0].id;

  // Insert line items
  if (lines.length > 0) {
    for (const line of lines) {
      const qty = Number(line.quantity ?? 1);
      const price = Number(line.unitPrice ?? line.rate ?? 0);
      await venueDb`
        INSERT INTO invoice_lines (invoice_id, description, rate, quantity, created_at)
        VALUES (${invoiceId}, ${line.description || "Service"}, ${price}, ${qty}, NOW());
      `;
    }
  } else if (total > 0) {
    await venueDb`
      INSERT INTO invoice_lines (invoice_id, description, rate, quantity, created_at)
      VALUES (${invoiceId}, ${finalDesc}, ${total}, 1, NOW());
    `;
  }

  if (access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "invoice.created",
      targetType: "invoice",
      targetId: invoiceId,
    });
  }

  return getInvoice(invoiceId, venueId);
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
  invoiceNumber:   r.invoice_number || `INV-${String(r.id).slice(0, 8).toUpperCase()}`,
  userId:          r.user_id,
  guestCustomerId: r.guest_customer_id,
  customerName:    r.customer_name || r.user_name || r.guest_name || "Walk-in Guest",
  customerPhone:   r.customer_phone || r.user_phone || r.guest_phone || null,
  customerGstin:   r.customer_gstin || null,
  invoiceType:     r.invoice_type || "B2C Invoice",
  description:     r.description || "",
  totalAmount:     Number(r.amount ?? 0),
  gstAmount:       Number(r.gst_amount ?? 0),
  status:          r.status || "issued",
  invoiceDate:     r.invoice_date ? new Date(r.invoice_date).toISOString().slice(0, 10) : null,
  createdAt:       r.created_at,
  updatedAt:       r.updated_at,
});

/**
 * VenueOS — Support domain (Phase 11)
 * Table: support_tickets
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const DEFAULT_STATUS = "open";

const formatTicket = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  createdByStaffId: r.created_by_staff_id,
  subject: r.subject,
  category: r.category,
  priority: r.priority,
  description: r.description,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const listSupportTickets = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT *
    FROM support_tickets
    WHERE venue_id = ${venueId}
    ORDER BY created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatTicket);
};

export const getSupportTicket = async (ticketId, venueId) => {
  const rows = await venueDb`
    SELECT *
    FROM support_tickets
    WHERE id = ${ticketId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] ? formatTicket(rows[0]) : null;
};

export const createSupportTicket = async (venueId, access, {
  subject, category, priority, description,
}) => {
  if (!subject?.trim()) {
    throw Object.assign(new Error("subject is required"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO support_tickets (
      venue_id, created_by_staff_id, subject, category, priority,
      description, status, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${access.staffAccountId},
      ${subject.trim()},
      ${category ?? null},
      ${priority ?? null},
      ${description ?? null},
      ${DEFAULT_STATUS},
      NOW(),
      NOW()
    )
    RETURNING *;
  `;

  const ticket = formatTicket(rows[0]);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "support_ticket.created",
    targetType: "support_ticket",
    targetId: ticket.id,
  });
  return ticket;
};

export const updateSupportTicket = async (ticketId, venueId, {
  subject, category, priority, description, status,
}) => {
  const existing = await getSupportTicket(ticketId, venueId);
  if (!existing) return null;

  const nextSubject = subject !== undefined ? subject : existing.subject;
  if (subject !== undefined && !String(subject).trim()) {
    throw Object.assign(new Error("subject cannot be empty"), { status: 400 });
  }

  const rows = await venueDb`
    UPDATE support_tickets
    SET
      subject     = ${nextSubject != null ? String(nextSubject).trim() : null},
      category    = ${category !== undefined ? category : existing.category},
      priority    = ${priority !== undefined ? priority : existing.priority},
      description = ${description !== undefined ? description : existing.description},
      status      = ${status !== undefined ? status : existing.status},
      updated_at  = NOW()
    WHERE id = ${ticketId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return rows[0] ? formatTicket(rows[0]) : null;
};

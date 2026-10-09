/**
 * VenueOS — Bulk Agreements Service
 * Table: bulk_agreements
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const formatAgreement = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  clientName: r.client_name,
  agreementType: r.agreement_type,
  facilityId: r.facility_id,
  facilityName: r.facility_name ?? null,
  startDate: r.start_date,
  endDate: r.end_date,
  startTime: r.start_time,
  endTime: r.end_time,
  amount: r.amount != null ? Number(r.amount) : 0,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const listBulkAgreements = async (venueId) => {
  const rows = await venueDb`
    SELECT
      ba.*,
      f.name AS facility_name
    FROM bulk_agreements ba
    LEFT JOIN facilities f ON f.id = ba.facility_id
    WHERE ba.venue_id = ${venueId}
    ORDER BY ba.created_at DESC;
  `;
  return rows.map(formatAgreement);
};

export const getBulkAgreement = async (id, venueId) => {
  const rows = await venueDb`
    SELECT
      ba.*,
      f.name AS facility_name
    FROM bulk_agreements ba
    LEFT JOIN facilities f ON f.id = ba.facility_id
    WHERE ba.id = ${id} AND ba.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] ? formatAgreement(rows[0]) : null;
};

export const createBulkAgreement = async (venueId, access, {
  clientName, agreementType = "Recurring", facilityId, startDate, endDate, startTime, endTime, amount = 0, status = "Draft"
}) => {
  if (!clientName?.trim()) {
    throw Object.assign(new Error("clientName is required"), { status: 400 });
  }

  const sTime = startTime ? (startTime.length === 5 ? `${startTime}:00` : startTime) : "18:00:00";
  const eTime = endTime ? (endTime.length === 5 ? `${endTime}:00` : endTime) : "20:00:00";
  const sDate = startDate || new Date().toISOString().slice(0, 10);
  const eDate = endDate || sDate;

  const rows = await venueDb`
    INSERT INTO bulk_agreements (
      venue_id, created_by_staff_id, client_name, agreement_type,
      facility_id, start_date, end_date, start_time, end_time,
      amount, status, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${access.staffAccountId || null},
      ${clientName.trim()},
      ${agreementType},
      ${facilityId || null},
      ${sDate}::date,
      ${eDate}::date,
      ${sTime}::time,
      ${eTime}::time,
      ${Number(amount) || 0},
      ${status},
      NOW(),
      NOW()
    )
    RETURNING id;
  `;

  const newId = rows[0].id;

  if (access.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "bulk_agreement.created",
      targetType: "bulk_agreement",
      targetId: newId,
    }).catch(() => {});
  }

  return getBulkAgreement(newId, venueId);
};

export const updateBulkAgreement = async (id, venueId, access, patch = {}) => {
  const existing = await getBulkAgreement(id, venueId);
  if (!existing) throw Object.assign(new Error("Agreement not found"), { status: 404 });

  const { clientName, agreementType, facilityId, startDate, endDate, startTime, endTime, amount, status } = patch;

  await venueDb`
    UPDATE bulk_agreements SET
      client_name    = COALESCE(${clientName != null ? clientName.trim() : null}, client_name),
      agreement_type = COALESCE(${agreementType != null ? agreementType : null}, agreement_type),
      facility_id    = COALESCE(${facilityId != null ? facilityId : null}, facility_id),
      start_date     = COALESCE(${startDate != null ? startDate : null}::date, start_date),
      end_date       = COALESCE(${endDate != null ? endDate : null}::date, end_date),
      start_time     = COALESCE(${startTime != null ? (startTime.length === 5 ? `${startTime}:00` : startTime) : null}::time, start_time),
      end_time       = COALESCE(${endTime != null ? (endTime.length === 5 ? `${endTime}:00` : endTime) : null}::time, end_time),
      amount         = COALESCE(${amount != null ? Number(amount) : null}, amount),
      status         = COALESCE(${status != null ? status : null}, status),
      updated_at     = NOW()
    WHERE id = ${id} AND venue_id = ${venueId};
  `;

  if (access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "bulk_agreement.updated",
      targetType: "bulk_agreement",
      targetId: id,
    }).catch(() => {});
  }

  return getBulkAgreement(id, venueId);
};

export const deleteBulkAgreement = async (id, venueId, access) => {
  const existing = await getBulkAgreement(id, venueId);
  if (!existing) throw Object.assign(new Error("Agreement not found"), { status: 404 });

  await venueDb`
    DELETE FROM bulk_agreements
    WHERE id = ${id} AND venue_id = ${venueId};
  `;

  if (access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "bulk_agreement.deleted",
      targetType: "bulk_agreement",
      targetId: id,
    }).catch(() => {});
  }

  return { success: true, id };
};

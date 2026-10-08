import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const VALID_STATUS = ["active", "suspended", "archived"];

export const getOrganisation = async (organisationId) => {
  const rows = await venueDb`
    SELECT id, name, status, created_at, updated_at
    FROM organisations WHERE id = ${organisationId} LIMIT 1;
  `;
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

export const updateOrganisation = async (organisationId, access, { name, status }) => {
  if (status && !VALID_STATUS.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUS.join(", ")}`), { status: 400 });
  }
  if (String(access.role).toLowerCase() !== "owner") {
    throw Object.assign(new Error("Only organisation owners can update the organisation"), { status: 403 });
  }

  const rows = await venueDb`
    UPDATE organisations
    SET
      name = COALESCE(${name ?? null}, name),
      status = COALESCE(${status ?? null}, status),
      updated_at = NOW()
    WHERE id = ${organisationId}
    RETURNING id, name, status, created_at, updated_at;
  `;
  if (!rows[0]) return null;

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "organisation.updated",
    targetType: "organisations",
    targetId: organisationId,
    metadata: { name, status },
  });

  return getOrganisation(organisationId);
};

export const archiveOrganisation = async (organisationId, access) => {
  if (String(access.role).toLowerCase() !== "owner") {
    throw Object.assign(new Error("Only organisation owners can archive the organisation"), { status: 403 });
  }
  const rows = await venueDb`
    UPDATE organisations
    SET status = 'archived', updated_at = NOW()
    WHERE id = ${organisationId}
    RETURNING id;
  `;
  if (!rows[0]) return false;

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId,
    venueId: access.venueId,
    action: "organisation.archived",
    targetType: "organisations",
    targetId: organisationId,
  });
  return true;
};

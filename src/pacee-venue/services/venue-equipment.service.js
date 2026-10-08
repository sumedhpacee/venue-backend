/**
 * VenueOS — Equipment domain (Phase 7)
 * Tables: equipment, equipment_issues
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const CONDITION_ARCHIVED = "archived";

const formatEquipment = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  assetName: r.asset_name,
  category: r.category,
  inventoryType: r.inventory_type,
  quantity: r.quantity != null ? Number(r.quantity) : null,
  rentalPrice: r.rental_price != null ? Number(r.rental_price) : null,
  deposit: r.deposit != null ? Number(r.deposit) : null,
  condition: r.condition,
  lastServiceDate: r.last_service_date,
  notes: r.notes,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatIssue = (r) => ({
  id: r.id,
  equipmentId: r.equipment_id,
  issuedToStaffId: r.issued_to_staff_id,
  issuedToStaffName: r.issued_to_staff_name ?? null,
  quantity: r.quantity != null ? Number(r.quantity) : null,
  notes: r.notes,
  issuedAt: r.issued_at,
  returnedAt: r.returned_at,
});

const getEquipmentRow = async (equipmentId, venueId) => {
  const rows = await venueDb`
    SELECT * FROM equipment
    WHERE id = ${equipmentId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] || null;
};

const assertStaffInVenue = async (venueId, staffAccountId) => {
  if (!staffAccountId) {
    throw Object.assign(new Error("issuedToStaffId is required"), { status: 400 });
  }
  const rows = await venueDb`
    SELECT 1 FROM staff_assignments
    WHERE staff_account_id = ${staffAccountId}
      AND venue_id = ${venueId}
      AND active = true
      AND (ends_at IS NULL OR ends_at > NOW())
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("Staff member is not assigned to this venue"), { status: 400 });
  }
};

export const listEquipment = async (venueId, { includeArchived = false, category } = {}) => {
  const rows = await venueDb`
    SELECT * FROM equipment
    WHERE venue_id = ${venueId}
      ${includeArchived ? venueDb`` : venueDb`AND (condition IS DISTINCT FROM ${CONDITION_ARCHIVED})`}
      ${category ? venueDb`AND category = ${category}` : venueDb``}
    ORDER BY created_at DESC NULLS LAST;
  `;
  return rows.map(formatEquipment);
};

export const getEquipment = async (equipmentId, venueId) => {
  const row = await getEquipmentRow(equipmentId, venueId);
  return row ? formatEquipment(row) : null;
};

export const createEquipment = async (venueId, access, {
  assetName, category, inventoryType, quantity, rentalPrice, deposit,
  condition, lastServiceDate, notes,
}) => {
  if (!assetName?.trim()) {
    throw Object.assign(new Error("assetName is required"), { status: 400 });
  }
  if (quantity != null && Number(quantity) < 0) {
    throw Object.assign(new Error("quantity must be >= 0"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO equipment (
      venue_id, asset_name, category, inventory_type, quantity,
      rental_price, deposit, condition, last_service_date, notes,
      created_at, updated_at
    )
    VALUES (
      ${venueId}, ${assetName.trim()}, ${category ?? null}, ${inventoryType ?? null},
      ${quantity != null ? Number(quantity) : null},
      ${rentalPrice != null ? Number(rentalPrice) : null},
      ${deposit != null ? Number(deposit) : null},
      ${condition ?? null},
      ${lastServiceDate ?? null}::date,
      ${notes ?? null},
      NOW(), NOW()
    )
    RETURNING *;
  `;
  const equipment = formatEquipment(rows[0]);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "equipment.created",
    targetType: "equipment",
    targetId: equipment.id,
  });
  return equipment;
};

export const updateEquipment = async (equipmentId, venueId, body) => {
  const existing = await getEquipmentRow(equipmentId, venueId);
  if (!existing) throw Object.assign(new Error("Equipment not found"), { status: 404 });
  if (existing.condition === CONDITION_ARCHIVED) {
    throw Object.assign(new Error("Archived equipment cannot be edited"), { status: 409 });
  }

  const {
    assetName, category, inventoryType, quantity, rentalPrice, deposit,
    condition, lastServiceDate, notes,
  } = body;

  if (quantity != null && Number(quantity) < 0) {
    throw Object.assign(new Error("quantity must be >= 0"), { status: 400 });
  }

  const rows = await venueDb`
    UPDATE equipment SET
      asset_name = COALESCE(${assetName != null ? assetName.trim() : null}, asset_name),
      category = COALESCE(${category !== undefined ? category : null}, category),
      inventory_type = COALESCE(${inventoryType !== undefined ? inventoryType : null}, inventory_type),
      quantity = COALESCE(${quantity != null ? Number(quantity) : null}, quantity),
      rental_price = COALESCE(${rentalPrice != null ? Number(rentalPrice) : null}, rental_price),
      deposit = COALESCE(${deposit != null ? Number(deposit) : null}, deposit),
      condition = COALESCE(${condition !== undefined ? condition : null}, condition),
      last_service_date = COALESCE(${lastServiceDate !== undefined ? lastServiceDate : null}::date, last_service_date),
      notes = COALESCE(${notes !== undefined ? notes : null}, notes),
      updated_at = NOW()
    WHERE id = ${equipmentId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatEquipment(rows[0]);
};

export const archiveEquipment = async (equipmentId, venueId, access) => {
  const rows = await venueDb`
    UPDATE equipment
    SET condition = ${CONDITION_ARCHIVED}, updated_at = NOW()
    WHERE id = ${equipmentId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  if (!rows[0]) throw Object.assign(new Error("Equipment not found"), { status: 404 });
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "equipment.archived",
    targetType: "equipment",
    targetId: equipmentId,
  });
  return formatEquipment(rows[0]);
};

export const listEquipmentIssues = async (equipmentId, venueId) => {
  const owned = await getEquipmentRow(equipmentId, venueId);
  if (!owned) throw Object.assign(new Error("Equipment not found"), { status: 404 });

  const rows = await venueDb`
    SELECT
      ei.*,
      sa.display_name AS issued_to_staff_name
    FROM equipment_issues ei
    LEFT JOIN staff_accounts sa ON sa.id = ei.issued_to_staff_id
    WHERE ei.equipment_id = ${equipmentId}
    ORDER BY ei.issued_at DESC NULLS LAST;
  `;
  return rows.map(formatIssue);
};

export const createEquipmentIssue = async (equipmentId, venueId, access, {
  issuedToStaffId, quantity, notes,
}) => {
  const owned = await getEquipmentRow(equipmentId, venueId);
  if (!owned) throw Object.assign(new Error("Equipment not found"), { status: 404 });
  if (owned.condition === CONDITION_ARCHIVED) {
    throw Object.assign(new Error("Cannot issue archived equipment"), { status: 409 });
  }
  if (quantity == null || Number(quantity) <= 0) {
    throw Object.assign(new Error("quantity must be a positive integer"), { status: 400 });
  }

  await assertStaffInVenue(venueId, issuedToStaffId);

  const rows = await venueDb`
    INSERT INTO equipment_issues (
      equipment_id, issued_to_staff_id, quantity, notes, issued_at
    )
    VALUES (
      ${equipmentId}, ${issuedToStaffId}, ${Number(quantity)},
      ${notes ?? null}, NOW()
    )
    RETURNING *;
  `;
  const issueId = rows[0].id;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "equipment_issue.created",
    targetType: "equipment_issue",
    targetId: issueId,
    metadata: { equipmentId },
  });
  const full = await venueDb`
    SELECT ei.*, sa.display_name AS issued_to_staff_name
    FROM equipment_issues ei
    LEFT JOIN staff_accounts sa ON sa.id = ei.issued_to_staff_id
    WHERE ei.id = ${issueId}
    LIMIT 1;
  `;
  return formatIssue(full[0]);
};

export const updateEquipmentIssue = async (issueId, venueId, {
  issuedToStaffId, quantity, notes, returnedAt,
}) => {
  const existing = await venueDb`
    SELECT ei.id, ei.equipment_id, e.venue_id
    FROM equipment_issues ei
    JOIN equipment e ON e.id = ei.equipment_id
    WHERE ei.id = ${issueId} AND e.venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) throw Object.assign(new Error("Equipment issue not found"), { status: 404 });

  if (issuedToStaffId !== undefined) {
    await assertStaffInVenue(venueId, issuedToStaffId);
  }
  if (quantity != null && Number(quantity) <= 0) {
    throw Object.assign(new Error("quantity must be a positive integer"), { status: 400 });
  }

  const rows = await venueDb`
    UPDATE equipment_issues SET
      issued_to_staff_id = COALESCE(${issuedToStaffId ?? null}, issued_to_staff_id),
      quantity = COALESCE(${quantity != null ? Number(quantity) : null}, quantity),
      notes = COALESCE(${notes !== undefined ? notes : null}, notes),
      returned_at = COALESCE(${returnedAt !== undefined ? returnedAt : null}::timestamptz, returned_at)
    WHERE id = ${issueId}
    RETURNING *;
  `;
  const full = await venueDb`
    SELECT ei.*, sa.display_name AS issued_to_staff_name
    FROM equipment_issues ei
    LEFT JOIN staff_accounts sa ON sa.id = ei.issued_to_staff_id
    WHERE ei.id = ${issueId}
    LIMIT 1;
  `;
  return formatIssue(full[0]);
};

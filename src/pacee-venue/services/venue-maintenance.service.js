/**
 * VenueOS — Maintenance domain (Phase 7)
 * Table: maintenance_tasks
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const STATUS_OPEN = "open";
const STATUS_COMPLETED = "completed";

const VALID_STATUSES = ["open", "scheduled", "in_progress", "completed"];
const VALID_PRIORITIES = ["high", "medium", "low"];

const formatTask = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  facilityId: r.facility_id,
  equipmentId: r.equipment_id,
  title: r.title,
  priority: r.priority,
  status: r.status,
  assignedToStaffId: r.assigned_to_staff_id,
  assignedToStaffName: r.assigned_to_staff_name ?? null,
  dueDate: r.due_date,
  description: r.description,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const assertStaffInVenue = async (venueId, staffAccountId) => {
  if (!staffAccountId) return;
  const rows = await venueDb`
    SELECT 1 FROM staff_assignments
    WHERE staff_account_id = ${staffAccountId}
      AND venue_id = ${venueId}
      AND active = true
      AND (ends_at IS NULL OR ends_at > NOW())
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("assignedToStaffId is not assigned to this venue"), { status: 400 });
  }
};

const assertFacilityInVenue = async (venueId, facilityId) => {
  if (!facilityId) return;
  const rows = await venueDb`
    SELECT id FROM facilities
    WHERE id = ${facilityId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("facilityId not found for this venue"), { status: 400 });
  }
};

const assertEquipmentInVenue = async (venueId, equipmentId) => {
  if (!equipmentId) return;
  const rows = await venueDb`
    SELECT id FROM equipment
    WHERE id = ${equipmentId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("equipmentId not found for this venue"), { status: 400 });
  }
};

export const listMaintenanceTasks = async (venueId, { status, priority, limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      mt.*,
      sa.display_name AS assigned_to_staff_name
    FROM maintenance_tasks mt
    LEFT JOIN staff_accounts sa ON sa.id = mt.assigned_to_staff_id
    WHERE mt.venue_id = ${venueId}
      ${status ? venueDb`AND mt.status = ${status}` : venueDb``}
      ${priority ? venueDb`AND mt.priority = ${priority}` : venueDb``}
    ORDER BY mt.due_date ASC NULLS LAST, mt.created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatTask);
};

export const getMaintenanceTask = async (taskId, venueId) => {
  const rows = await venueDb`
    SELECT
      mt.*,
      sa.display_name AS assigned_to_staff_name
    FROM maintenance_tasks mt
    LEFT JOIN staff_accounts sa ON sa.id = mt.assigned_to_staff_id
    WHERE mt.id = ${taskId} AND mt.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] ? formatTask(rows[0]) : null;
};

export const createMaintenanceTask = async (venueId, access, {
  facilityId, equipmentId, title, priority, assignedToStaffId, dueDate, description,
}) => {
  if (!title?.trim()) {
    throw Object.assign(new Error("title is required"), { status: 400 });
  }
  if (priority != null && !VALID_PRIORITIES.includes(String(priority).toLowerCase())) {
    throw Object.assign(new Error(`priority must be one of: ${VALID_PRIORITIES.join(", ")}`), { status: 400 });
  }

  await assertFacilityInVenue(venueId, facilityId);
  await assertEquipmentInVenue(venueId, equipmentId);
  await assertStaffInVenue(venueId, assignedToStaffId);

  const rows = await venueDb`
    INSERT INTO maintenance_tasks (
      venue_id, facility_id, equipment_id, title, priority, status,
      assigned_to_staff_id, due_date, description, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${facilityId ?? null},
      ${equipmentId ?? null},
      ${title.trim()},
      ${priority != null ? String(priority).toLowerCase() : null},
      ${STATUS_OPEN},
      ${assignedToStaffId ?? null},
      ${dueDate ?? null}::date,
      ${description ?? null},
      NOW(), NOW()
    )
    RETURNING id;
  `;
  const taskId = rows[0].id;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "maintenance_task.created",
    targetType: "maintenance_task",
    targetId: taskId,
  });
  return getMaintenanceTask(taskId, venueId);
};

export const updateMaintenanceTask = async (taskId, venueId, {
  facilityId, equipmentId, title, priority, status, assignedToStaffId, dueDate, description,
}) => {
  const existing = await getMaintenanceTask(taskId, venueId);
  if (!existing) throw Object.assign(new Error("Maintenance task not found"), { status: 404 });

  if (status != null && !VALID_STATUSES.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUSES.join(", ")}`), { status: 400 });
  }
  if (priority != null && !VALID_PRIORITIES.includes(String(priority).toLowerCase())) {
    throw Object.assign(new Error(`priority must be one of: ${VALID_PRIORITIES.join(", ")}`), { status: 400 });
  }

  if (facilityId !== undefined) await assertFacilityInVenue(venueId, facilityId);
  if (equipmentId !== undefined) await assertEquipmentInVenue(venueId, equipmentId);
  if (assignedToStaffId !== undefined) await assertStaffInVenue(venueId, assignedToStaffId);

  await venueDb`
    UPDATE maintenance_tasks SET
      facility_id = COALESCE(${facilityId !== undefined ? facilityId : null}, facility_id),
      equipment_id = COALESCE(${equipmentId !== undefined ? equipmentId : null}, equipment_id),
      title = COALESCE(${title != null ? title.trim() : null}, title),
      priority = COALESCE(${priority != null ? String(priority).toLowerCase() : null}, priority),
      status = COALESCE(${status ?? null}, status),
      assigned_to_staff_id = COALESCE(${assignedToStaffId !== undefined ? assignedToStaffId : null}, assigned_to_staff_id),
      due_date = COALESCE(${dueDate !== undefined ? dueDate : null}::date, due_date),
      description = COALESCE(${description !== undefined ? description : null}, description),
      updated_at = NOW()
    WHERE id = ${taskId} AND venue_id = ${venueId};
  `;
  return getMaintenanceTask(taskId, venueId);
};

export const completeMaintenanceTask = async (taskId, venueId, access) => {
  const existing = await getMaintenanceTask(taskId, venueId);
  if (!existing) throw Object.assign(new Error("Maintenance task not found"), { status: 404 });
  if (existing.status === STATUS_COMPLETED) return existing;

  await venueDb`
    UPDATE maintenance_tasks
    SET status = ${STATUS_COMPLETED}, updated_at = NOW()
    WHERE id = ${taskId} AND venue_id = ${venueId};
  `;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "maintenance_task.completed",
    targetType: "maintenance_task",
    targetId: taskId,
  });
  return getMaintenanceTask(taskId, venueId);
};

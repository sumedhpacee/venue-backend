/**
 * VenueOS — Academies domain (Phase 6)
 * Tables: academies, academy_batches, academy_roster
 */
import { venueDb } from "../../config/db-venue.js";
import { assertCustomerInVenue } from "./venue-customer-scope.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const STATUS_ACTIVE = "active";
const STATUS_ARCHIVED = "archived";

export const formatAcademyRow = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  name: r.name,
  sportId: r.sport_id,
  sportName: r.sport_name ?? null,
  description: r.description,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const formatAcademyBatchRow = (r) => ({
  id: r.id,
  academyId: r.academy_id,
  name: r.name,
  coachStaffId: r.coach_staff_id,
  days: r.days,
  startTime: r.start_time,
  endTime: r.end_time,
  capacity: r.capacity != null ? Number(r.capacity) : null,
  fee: r.fee != null ? Number(r.fee) : null,
  rosterCount: Number(r.roster_count ?? 0),
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatRosterMember = (r) => ({
  id: r.id,
  batchId: r.batch_id,
  userId: r.user_id,
  guestCustomerId: r.guest_customer_id,
  customerName: r.customer_name ?? null,
  customerPhone: r.customer_phone ?? null,
  joinedAt: r.joined_at,
  leftAt: r.left_at,
});

const assertSportForVenue = async (venueId, sportId) => {
  const sport = await venueDb`
    SELECT id FROM sports WHERE id = ${sportId} LIMIT 1;
  `;
  if (!sport[0]) {
    throw Object.assign(new Error("sportId not found"), { status: 400 });
  }
  const vs = await venueDb`
    SELECT 1 FROM venue_sports
    WHERE venue_id = ${venueId} AND sport_id = ${sportId}
    LIMIT 1;
  `;
  if (!vs[0]) {
    throw Object.assign(new Error("sportId must belong to this venue (venue_sports)"), { status: 400 });
  }
};

const assertCoachStaff = async (coachStaffId) => {
  const rows = await venueDb`
    SELECT id FROM staff_accounts WHERE id = ${coachStaffId} LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("coachStaffId not found"), { status: 400 });
  }
};

const getAcademyRow = async (academyId, venueId) => {
  const rows = await venueDb`
    SELECT a.*, s.name AS sport_name
    FROM academies a
    LEFT JOIN sports s ON s.id = a.sport_id
    WHERE a.id = ${academyId} AND a.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] || null;
};

export const getBatchInVenue = async (batchId, venueId) => {
  const rows = await venueDb`
    SELECT b.*
    FROM academy_batches b
    JOIN academies a ON a.id = b.academy_id
    WHERE b.id = ${batchId} AND a.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] || null;
};

export const listAcademies = async (venueId, { includeArchived = false } = {}) => {
  const rows = await venueDb`
    SELECT a.*, s.name AS sport_name
    FROM academies a
    LEFT JOIN sports s ON s.id = a.sport_id
    WHERE a.venue_id = ${venueId}
      ${includeArchived ? venueDb`` : venueDb`AND (a.status IS DISTINCT FROM ${STATUS_ARCHIVED})`}
    ORDER BY a.created_at DESC NULLS LAST;
  `;
  return rows.map(formatAcademyRow);
};

export const getAcademy = async (academyId, venueId) => {
  const row = await getAcademyRow(academyId, venueId);
  return row ? formatAcademyRow(row) : null;
};

export const createAcademy = async (venueId, access, { name, sportId, description }) => {
  if (!name?.trim()) {
    throw Object.assign(new Error("name is required"), { status: 400 });
  }
  if (sportId != null) {
    await assertSportForVenue(venueId, Number(sportId));
  }

  const rows = await venueDb`
    INSERT INTO academies (
      venue_id, name, sport_id, description, status, created_at, updated_at
    )
    VALUES (
      ${venueId}, ${name.trim()},
      ${sportId != null ? Number(sportId) : null},
      ${description ?? null},
      ${STATUS_ACTIVE}, NOW(), NOW()
    )
    RETURNING *;
  `;
  const academy = formatAcademyRow(rows[0]);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "academy.created",
    targetType: "academy",
    targetId: academy.id,
  });
  return academy;
};

export const updateAcademy = async (academyId, venueId, { name, sportId, description }) => {
  const existing = await getAcademyRow(academyId, venueId);
  if (!existing) throw Object.assign(new Error("Academy not found"), { status: 404 });
  if (existing.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Archived academies cannot be edited"), { status: 409 });
  }

  if (sportId !== undefined) {
    if (sportId != null) {
      await assertSportForVenue(venueId, Number(sportId));
    }
  }

  const rows = await venueDb`
    UPDATE academies SET
      name = COALESCE(${name != null ? name.trim() : null}, name),
      sport_id = CASE
        WHEN ${sportId !== undefined} THEN ${sportId != null ? Number(sportId) : null}
        ELSE sport_id
      END,
      description = COALESCE(${description !== undefined ? description : null}, description),
      updated_at = NOW()
    WHERE id = ${academyId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatAcademyRow(rows[0]);
};

export const archiveAcademy = async (academyId, venueId, access) => {
  const rows = await venueDb`
    UPDATE academies
    SET status = ${STATUS_ARCHIVED}, updated_at = NOW()
    WHERE id = ${academyId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  if (!rows[0]) throw Object.assign(new Error("Academy not found"), { status: 404 });
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "academy.archived",
    targetType: "academy",
    targetId: academyId,
  });
  return formatAcademyRow(rows[0]);
};

export const listBatchesForAcademy = async (academyId, venueId) => {
  const academy = await getAcademyRow(academyId, venueId);
  if (!academy) throw Object.assign(new Error("Academy not found"), { status: 404 });

  const rows = await venueDb`
    SELECT
      b.*,
      COUNT(ar.id) FILTER (WHERE ar.left_at IS NULL)::int AS roster_count
    FROM academy_batches b
    LEFT JOIN academy_roster ar ON ar.batch_id = b.id
    WHERE b.academy_id = ${academyId}
    GROUP BY b.id
    ORDER BY b.created_at DESC NULLS LAST;
  `;
  return rows.map(formatAcademyBatchRow);
};

export const createBatch = async (academyId, venueId, access, body) => {
  const academy = await getAcademyRow(academyId, venueId);
  if (!academy) throw Object.assign(new Error("Academy not found"), { status: 404 });
  if (academy.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Cannot add batches to an archived academy"), { status: 409 });
  }

  const {
    name,
    coachStaffId,
    days,
    startTime,
    endTime,
    capacity,
    fee,
  } = body || {};

  if (!name?.trim()) {
    throw Object.assign(new Error("name is required"), { status: 400 });
  }
  if (coachStaffId) {
    await assertCoachStaff(coachStaffId);
  }
  if (capacity != null && Number(capacity) < 0) {
    throw Object.assign(new Error("capacity must be >= 0"), { status: 400 });
  }
  if (fee != null && Number(fee) < 0) {
    throw Object.assign(new Error("fee must be >= 0"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO academy_batches (
      academy_id, name, coach_staff_id, days, start_time, end_time,
      capacity, fee, status, created_at, updated_at
    )
    VALUES (
      ${academyId}, ${name.trim()},
      ${coachStaffId ?? null},
      ${days ?? null},
      ${startTime ?? null},
      ${endTime ?? null},
      ${capacity != null ? Number(capacity) : null},
      ${fee != null ? Number(fee) : null},
      ${STATUS_ACTIVE}, NOW(), NOW()
    )
    RETURNING *;
  `;
  const batch = formatAcademyBatchRow(rows[0]);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "academy_batch.created",
    targetType: "academy_batch",
    targetId: batch.id,
  });
  return batch;
};

export const updateBatch = async (batchId, venueId, body) => {
  const existing = await getBatchInVenue(batchId, venueId);
  if (!existing) throw Object.assign(new Error("Batch not found"), { status: 404 });
  if (existing.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Archived batches cannot be edited"), { status: 409 });
  }

  const {
    name,
    coachStaffId,
    days,
    startTime,
    endTime,
    capacity,
    fee,
  } = body || {};

  if (coachStaffId !== undefined && coachStaffId != null) {
    await assertCoachStaff(coachStaffId);
  }
  if (capacity != null && Number(capacity) < 0) {
    throw Object.assign(new Error("capacity must be >= 0"), { status: 400 });
  }
  if (fee != null && Number(fee) < 0) {
    throw Object.assign(new Error("fee must be >= 0"), { status: 400 });
  }

  const rows = await venueDb`
    UPDATE academy_batches SET
      name = COALESCE(${name != null ? name.trim() : null}, name),
      coach_staff_id = CASE
        WHEN ${coachStaffId !== undefined} THEN ${coachStaffId ?? null}
        ELSE coach_staff_id
      END,
      days = COALESCE(${days !== undefined ? days : null}, days),
      start_time = COALESCE(${startTime !== undefined ? startTime : null}, start_time),
      end_time = COALESCE(${endTime !== undefined ? endTime : null}, end_time),
      capacity = COALESCE(${capacity != null ? Number(capacity) : null}, capacity),
      fee = COALESCE(${fee != null ? Number(fee) : null}, fee),
      updated_at = NOW()
    WHERE id = ${batchId}
    RETURNING *;
  `;
  return formatAcademyBatchRow(rows[0]);
};

export const archiveBatch = async (batchId, venueId, access) => {
  const existing = await getBatchInVenue(batchId, venueId);
  if (!existing) throw Object.assign(new Error("Batch not found"), { status: 404 });

  const rows = await venueDb`
    UPDATE academy_batches
    SET status = ${STATUS_ARCHIVED}, updated_at = NOW()
    WHERE id = ${batchId}
    RETURNING *;
  `;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "academy_batch.archived",
    targetType: "academy_batch",
    targetId: batchId,
  });
  return formatAcademyBatchRow(rows[0]);
};

export const listRoster = async (batchId, venueId) => {
  const batch = await getBatchInVenue(batchId, venueId);
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });

  const rows = await venueDb`
    SELECT
      r.id, r.batch_id, r.user_id, r.guest_customer_id, r.joined_at, r.left_at,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM academy_roster r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN guest_customers gc ON gc.id = r.guest_customer_id
    WHERE r.batch_id = ${batchId} AND r.left_at IS NULL
    ORDER BY r.joined_at ASC NULLS LAST;
  `;
  return rows.map(formatRosterMember);
};

export const addRosterMember = async (batchId, venueId, { userId, guestCustomerId }) => {
  const batch = await getBatchInVenue(batchId, venueId);
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });
  if (batch.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Cannot add roster members to an archived batch"), { status: 409 });
  }

  const cust = await assertCustomerInVenue(venueId, { userId, guestCustomerId });

  const activeDup = cust.userId
    ? await venueDb`
        SELECT id FROM academy_roster
        WHERE batch_id = ${batchId}
          AND user_id = ${cust.userId}
          AND left_at IS NULL
        LIMIT 1;
      `
    : await venueDb`
        SELECT id FROM academy_roster
        WHERE batch_id = ${batchId}
          AND guest_customer_id = ${cust.guestCustomerId}
          AND left_at IS NULL
        LIMIT 1;
      `;
  if (activeDup[0]) {
    throw Object.assign(
      new Error("Customer is already on this batch roster"),
      { status: 409 }
    );
  }

  if (batch.capacity != null) {
    const countRows = await venueDb`
      SELECT COUNT(*)::int AS c FROM academy_roster
      WHERE batch_id = ${batchId} AND left_at IS NULL;
    `;
    if (countRows[0].c >= batch.capacity) {
      throw Object.assign(new Error("Batch is at capacity"), { status: 409 });
    }
  }

  const rows = await venueDb`
    INSERT INTO academy_roster (batch_id, user_id, guest_customer_id, joined_at)
    VALUES (
      ${batchId},
      ${cust.userId},
      ${cust.guestCustomerId},
      NOW()
    )
    RETURNING id;
  `;
  return getRosterMember(rows[0].id, batchId, venueId);
};

const getRosterMember = async (memberId, batchId, venueId) => {
  const batch = await getBatchInVenue(batchId, venueId);
  if (!batch) return null;

  const rows = await venueDb`
    SELECT
      r.id, r.batch_id, r.user_id, r.guest_customer_id, r.joined_at, r.left_at,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM academy_roster r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN guest_customers gc ON gc.id = r.guest_customer_id
    WHERE r.id = ${memberId} AND r.batch_id = ${batchId}
    LIMIT 1;
  `;
  return rows[0] ? formatRosterMember(rows[0]) : null;
};

export const removeRosterMember = async (batchId, memberId, venueId) => {
  const batch = await getBatchInVenue(batchId, venueId);
  if (!batch) throw Object.assign(new Error("Batch not found"), { status: 404 });

  const existing = await venueDb`
    SELECT id, left_at FROM academy_roster
    WHERE id = ${memberId} AND batch_id = ${batchId}
    LIMIT 1;
  `;
  if (!existing[0]) throw Object.assign(new Error("Roster member not found"), { status: 404 });
  if (existing[0].left_at) {
    return getRosterMember(memberId, batchId, venueId);
  }

  await venueDb`
    UPDATE academy_roster
    SET left_at = NOW()
    WHERE id = ${memberId} AND batch_id = ${batchId};
  `;
  return getRosterMember(memberId, batchId, venueId);
};

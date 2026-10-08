/**
 * VenueOS — Memberships domain (Phase 5)
 * Tables: membership_plans, memberships
 */
import { venueDb } from "../../config/db-venue.js";
import { assertCustomerInVenue } from "./venue-customer-scope.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const PLAN_ACTIVE = "active";
const PLAN_ARCHIVED = "archived";
const MEM_ACTIVE = "active";
const MEM_EXPIRED = "expired";
const MEM_CANCELLED = "cancelled";

const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
};

const formatPlan = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  name: r.name,
  description: r.description,
  price: r.price != null ? Number(r.price) : null,
  durationDays: r.duration_days,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatMembership = (r) => {
  const status = r.status;
  let displayStatus = status;
  if (status === MEM_ACTIVE && r.end_date) {
    const end = new Date(`${r.end_date}T00:00:00Z`);
    const limit = new Date();
    limit.setUTCDate(limit.getUTCDate() + 30);
    if (end <= limit && end >= new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z")) {
      displayStatus = "expiring_soon";
    }
  }
  return {
    id: r.id,
    membershipPlanId: r.membership_plan_id,
    planName: r.plan_name ?? null,
    planPrice: r.plan_price != null ? Number(r.plan_price) : null,
    userId: r.user_id,
    guestCustomerId: r.guest_customer_id,
    customerName: r.customer_name ?? null,
    customerPhone: r.customer_phone ?? null,
    startDate: r.start_date,
    endDate: r.end_date,
    status,
    displayStatus,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

export const listPlans = async (venueId, { includeArchived = false } = {}) => {
  const rows = await venueDb`
    SELECT * FROM membership_plans
    WHERE venue_id = ${venueId}
      ${includeArchived ? venueDb`` : venueDb`AND (status IS DISTINCT FROM ${PLAN_ARCHIVED})`}
    ORDER BY created_at DESC NULLS LAST;
  `;
  return rows.map(formatPlan);
};

export const createPlan = async (venueId, access, { name, description, price, durationDays }) => {
  if (!name?.trim()) throw Object.assign(new Error("name is required"), { status: 400 });
  if (durationDays == null || Number(durationDays) <= 0) {
    throw Object.assign(new Error("durationDays must be a positive integer"), { status: 400 });
  }
  if (price == null || Number(price) < 0) {
    throw Object.assign(new Error("price must be >= 0"), { status: 400 });
  }
  const rows = await venueDb`
    INSERT INTO membership_plans (
      venue_id, name, description, price, duration_days, status, created_at, updated_at
    )
    VALUES (
      ${venueId}, ${name.trim()}, ${description ?? null},
      ${Number(price)}, ${Number(durationDays)}, ${PLAN_ACTIVE}, NOW(), NOW()
    )
    RETURNING *;
  `;
  const plan = formatPlan(rows[0]);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "membership_plan.created",
    targetType: "membership_plan",
    targetId: plan.id,
  });
  return plan;
};

export const updatePlan = async (planId, venueId, { name, description, price, durationDays }) => {
  const existing = await venueDb`
    SELECT id, status FROM membership_plans
    WHERE id = ${planId} AND venue_id = ${venueId} LIMIT 1;
  `;
  if (!existing[0]) throw Object.assign(new Error("Plan not found"), { status: 404 });
  if (existing[0].status === PLAN_ARCHIVED) {
    throw Object.assign(new Error("Archived plans cannot be edited"), { status: 409 });
  }
  const rows = await venueDb`
    UPDATE membership_plans SET
      name = COALESCE(${name != null ? name.trim() : null}, name),
      description = COALESCE(${description !== undefined ? description : null}, description),
      price = COALESCE(${price != null ? Number(price) : null}, price),
      duration_days = COALESCE(${durationDays != null ? Number(durationDays) : null}, duration_days),
      updated_at = NOW()
    WHERE id = ${planId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatPlan(rows[0]);
};

export const archivePlan = async (planId, venueId, access) => {
  const rows = await venueDb`
    UPDATE membership_plans
    SET status = ${PLAN_ARCHIVED}, updated_at = NOW()
    WHERE id = ${planId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  if (!rows[0]) throw Object.assign(new Error("Plan not found"), { status: 404 });
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "membership_plan.archived",
    targetType: "membership_plan",
    targetId: planId,
  });
  return formatPlan(rows[0]);
};

export const listMemberships = async (venueId, { status, q, limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      m.id, m.membership_plan_id, m.user_id, m.guest_customer_id,
      m.start_date, m.end_date, m.status, m.created_at, m.updated_at,
      p.name AS plan_name, p.price AS plan_price, p.venue_id,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM memberships m
    JOIN membership_plans p ON p.id = m.membership_plan_id
    LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN guest_customers gc ON gc.id = m.guest_customer_id
    WHERE p.venue_id = ${venueId}
      ${status ? venueDb`AND m.status = ${status}` : venueDb``}
      ${q ? venueDb`AND (
        LOWER(COALESCE(u.display_name, gc.name, '')) LIKE ${"%" + q.toLowerCase() + "%"}
        OR LOWER(COALESCE(p.name, '')) LIKE ${"%" + q.toLowerCase() + "%"}
      )` : venueDb``}
    ORDER BY m.created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatMembership);
};

export const getMembership = async (id, venueId) => {
  const rows = await venueDb`
    SELECT
      m.id, m.membership_plan_id, m.user_id, m.guest_customer_id,
      m.start_date, m.end_date, m.status, m.created_at, m.updated_at,
      p.name AS plan_name, p.price AS plan_price, p.venue_id,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM memberships m
    JOIN membership_plans p ON p.id = m.membership_plan_id
    LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN guest_customers gc ON gc.id = m.guest_customer_id
    WHERE m.id = ${id} AND p.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] ? formatMembership(rows[0]) : null;
};

export const assignMembership = async (venueId, access, {
  membershipPlanId, userId, guestCustomerId, startDate,
}) => {
  if (!membershipPlanId || !startDate) {
    throw Object.assign(new Error("membershipPlanId and startDate are required"), { status: 400 });
  }
  const cust = await assertCustomerInVenue(venueId, { userId, guestCustomerId });

  const planRows = await venueDb`
    SELECT id, duration_days, status FROM membership_plans
    WHERE id = ${membershipPlanId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  const plan = planRows[0];
  if (!plan) throw Object.assign(new Error("Plan not found"), { status: 404 });
  if (plan.status === PLAN_ARCHIVED) {
    throw Object.assign(new Error("Cannot assign an archived plan"), { status: 400 });
  }
  if (!plan.duration_days || plan.duration_days <= 0) {
    throw Object.assign(new Error("Plan is missing durationDays"), { status: 422 });
  }

  const activeDup = cust.userId
    ? await venueDb`
        SELECT m.id FROM memberships m
        JOIN membership_plans p ON p.id = m.membership_plan_id
        WHERE p.venue_id = ${venueId}
          AND m.status = ${MEM_ACTIVE}
          AND m.membership_plan_id = ${membershipPlanId}
          AND m.user_id = ${cust.userId}
        LIMIT 1;
      `
    : await venueDb`
        SELECT m.id FROM memberships m
        JOIN membership_plans p ON p.id = m.membership_plan_id
        WHERE p.venue_id = ${venueId}
          AND m.status = ${MEM_ACTIVE}
          AND m.membership_plan_id = ${membershipPlanId}
          AND m.guest_customer_id = ${cust.guestCustomerId}
        LIMIT 1;
      `;
  if (activeDup[0]) {
    throw Object.assign(
      new Error("Customer already has an active membership on this plan"),
      { status: 409 }
    );
  }

  const endDate = addDays(startDate, plan.duration_days);
  const rows = await venueDb`
    INSERT INTO memberships (
      membership_plan_id, user_id, guest_customer_id,
      start_date, end_date, status, created_at, updated_at
    )
    VALUES (
      ${membershipPlanId},
      ${cust.userId},
      ${cust.guestCustomerId},
      ${startDate}::date,
      ${endDate}::date,
      ${MEM_ACTIVE},
      NOW(), NOW()
    )
    RETURNING id;
  `;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "membership.assigned",
    targetType: "membership",
    targetId: rows[0].id,
  });
  return getMembership(rows[0].id, venueId);
};

export const updateMembership = async (id, venueId, { status, endDate }) => {
  const existing = await getMembership(id, venueId);
  if (!existing) throw Object.assign(new Error("Membership not found"), { status: 404 });

  if (status != null && ![MEM_ACTIVE, MEM_EXPIRED, MEM_CANCELLED].includes(status)) {
    throw Object.assign(new Error("status must be active, expired, or cancelled"), { status: 400 });
  }

  await venueDb`
    UPDATE memberships SET
      status = COALESCE(${status ?? null}, status),
      end_date = COALESCE(${endDate ?? null}::date, end_date),
      updated_at = NOW()
    WHERE id = ${id};
  `;
  return getMembership(id, venueId);
};

export const cancelMembership = async (id, venueId, access) => {
  const existing = await getMembership(id, venueId);
  if (!existing) throw Object.assign(new Error("Membership not found"), { status: 404 });
  if (existing.status === MEM_CANCELLED) return existing;

  await venueDb`
    UPDATE memberships
    SET status = ${MEM_CANCELLED}, updated_at = NOW()
    WHERE id = ${id};
  `;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "membership.cancelled",
    targetType: "membership",
    targetId: id,
  });
  return getMembership(id, venueId);
};

export const renewMembership = async (id, venueId, access, { startDate } = {}) => {
  const existing = await getMembership(id, venueId);
  if (!existing) throw Object.assign(new Error("Membership not found"), { status: 404 });

  const planRows = await venueDb`
    SELECT id, duration_days, status FROM membership_plans
    WHERE id = ${existing.membershipPlanId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  const plan = planRows[0];
  if (!plan || plan.status === PLAN_ARCHIVED) {
    throw Object.assign(new Error("Plan is not available for renewal"), { status: 400 });
  }
  if (!plan.duration_days || plan.duration_days <= 0) {
    throw Object.assign(new Error("Plan is missing durationDays"), { status: 422 });
  }

  const renewStart =
    startDate ||
    (existing.endDate && existing.endDate > new Date().toISOString().slice(0, 10)
      ? existing.endDate
      : new Date().toISOString().slice(0, 10));

  // Close prior membership if still active
  if (existing.status === MEM_ACTIVE) {
    await venueDb`
      UPDATE memberships
      SET status = ${MEM_EXPIRED}, updated_at = NOW()
      WHERE id = ${id};
    `;
  }

  return assignMembership(venueId, access, {
    membershipPlanId: existing.membershipPlanId,
    userId: existing.userId,
    guestCustomerId: existing.guestCustomerId,
    startDate: renewStart,
  });
};

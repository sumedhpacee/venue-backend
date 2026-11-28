/**
 * ============================================================
 * VenueOS — Pricing Service (Rules 8, 9)
 * ============================================================
 *
 * Business rules:
 *  - pricing_rules has status: draft | active
 *  - Only ACTIVE rules affect PACEE / player-facing pricing
 *  - Draft rules never touch venue_pricing
 *  - When a rule is set to active, it syncs to venue_pricing
 *  - No automatic priority winner — owner resolves conflicts
 *  - pricing_rules.price is a DIRECT price (not a %)
 *  - venue_pricing_rules hard delete is NOT done; they are
 *    set to inactive/archived to preserve history
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";
import {
  findOverlappingActiveWindow,
  pricingWindowsOverlap,
  windowsToDeleteOnRuleChange,
} from "./venue-booking-price.js";

export { findOverlappingActiveWindow, pricingWindowsOverlap };

const VALID_STATUSES = ["draft", "active"];

const assertNoActiveOverlap = async (
  venueId,
  candidate,
  {
    excludeRuleId = null,
    excludeSlotId = null,
    excludeSlotStart = null,
    excludeSlotEnd = null,
    facilityId = null,
  } = {},
) => {
  // Overlap is scoped per facility (or venue-wide when facilityId is null).
  // pricing_rules.id is UUID — never cast excludeRuleId to ::int.
  const ruleRows = await venueDb`
    SELECT id, start_time, end_time
    FROM pricing_rules
    WHERE venue_id = ${venueId}
      AND status = 'active'
      AND (${excludeRuleId}::uuid IS NULL OR id <> ${excludeRuleId}::uuid)
      AND (
        (${facilityId}::uuid IS NULL AND facility_id IS NULL)
        OR (${facilityId}::uuid IS NOT NULL AND facility_id = ${facilityId}::uuid)
      )
  `;
  // venue_pricing is venue-wide only — check it for venue-wide rules, not facility rules.
  const slotRows = facilityId
    ? []
    : await venueDb`
    SELECT id, start_time, end_time
    FROM venue_pricing
    WHERE venue_id = ${venueId}
      AND (${excludeSlotId}::int IS NULL OR id <> ${excludeSlotId})
      AND (
        ${excludeSlotStart}::time IS NULL
        OR ${excludeSlotEnd}::time IS NULL
        OR NOT (start_time = ${excludeSlotStart}::time AND end_time = ${excludeSlotEnd}::time)
      )
  `;
  const overlap = findOverlappingActiveWindow(candidate, [
    ...ruleRows.map((r) => ({ startTime: r.start_time, endTime: r.end_time })),
    ...slotRows.map((r) => ({ startTime: r.start_time, endTime: r.end_time })),
  ]);
  if (overlap) {
    throw Object.assign(
      new Error("Active pricing windows cannot overlap for this facility"),
      { status: 400 },
    );
  }
};

const deleteVenuePricingWindow = async (venueId, startTime, endTime) => {
  if (!startTime || !endTime) return;
  await venueDb`
    DELETE FROM venue_pricing
    WHERE venue_id = ${venueId}
      AND start_time = ${startTime}::time
      AND end_time = ${endTime}::time
  `;
};

// ─────────────────────────────────────────────────────────────
// getPricingRules
// ─────────────────────────────────────────────────────────────
/** Returns all pricing rules for a venue (draft + active). */
export const getPricingRules = async (venueId) => {
  const rows = await venueDb`
    SELECT
      pr.id, pr.venue_id, pr.name, pr.priority, pr.start_time, pr.end_time,
      pr.price, pr.status, pr.active, pr.created_at, pr.updated_at,
      pr.facility_id, f.name AS facility_name
    FROM   pricing_rules pr
    LEFT JOIN facilities f ON f.id = pr.facility_id
    WHERE  pr.venue_id = ${venueId}
    ORDER  BY pr.start_time ASC, pr.name ASC;
  `;
  return rows.map(formatRule);
};

// ─────────────────────────────────────────────────────────────
// getVenuePricing  (direct PACEE venue_pricing table)
// ─────────────────────────────────────────────────────────────
/** Returns current venue_pricing rows (what PACEE uses for booking prices). */
export const getVenuePricing = async (venueId) => {
  const rows = await venueDb`
    SELECT id, start_time, end_time, price
    FROM   venue_pricing
    WHERE  venue_id = ${venueId}
    ORDER  BY start_time ASC;
  `;
  return rows.map((r) => ({
    id:        r.id,
    startTime: r.start_time,
    endTime:   r.end_time,
    price:     Number(r.price),
  }));
};

// ─────────────────────────────────────────────────────────────
// createPricingRule
// ─────────────────────────────────────────────────────────────
/**
 * Creates a new pricing rule. Defaults to draft status.
 * If status is 'active', also syncs to venue_pricing.
 */
export const createPricingRule = async (venueId, accessOrParams, maybeParams) => {
  const isAccess = accessOrParams && (accessOrParams.staffAccountId || accessOrParams.organisationId);
  const access = isAccess ? accessOrParams : null;
  const {
    startTime,
    endTime,
    price,
    status = "draft",
    name,
    priority,
    facilityId = null,
  } = (isAccess ? maybeParams : accessOrParams) || {};

  if (!VALID_STATUSES.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUSES.join(", ")}`), { status: 400 });
  }

  let resolvedFacilityId = facilityId ? String(facilityId).trim() : null;
  if (resolvedFacilityId) {
    const fac = await venueDb`
      SELECT id FROM facilities
      WHERE id = ${resolvedFacilityId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (!fac[0]) {
      throw Object.assign(new Error("Facility not found for this venue"), { status: 404 });
    }
  } else {
    resolvedFacilityId = null;
  }

  // name + priority are NOT NULL in DDL; synthesize defaults for VenueOS UI
  const ruleName = (name && String(name).trim()) || `${startTime}-${endTime}`;
  const rulePriority = Number.isFinite(Number(priority)) ? Number(priority) : 100;

  if (status === "active") {
    await assertNoActiveOverlap(venueId, { startTime, endTime }, { facilityId: resolvedFacilityId });
  }

  const rows = await venueDb`
    INSERT INTO pricing_rules (
      venue_id, facility_id, name, priority, start_time, end_time, price, status, active, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${resolvedFacilityId},
      ${ruleName},
      ${rulePriority},
      ${startTime}::time,
      ${endTime}::time,
      ${price},
      ${status},
      ${status === "active"},
      NOW(),
      NOW()
    )
    RETURNING id, venue_id, facility_id, name, start_time, end_time, price, status, active, created_at, updated_at;
  `;
  const rule = rows[0];

  // Only venue-wide rules sync into PACEE venue_pricing (no facility column there).
  if (status === "active" && !resolvedFacilityId) {
    await syncRuleToVenuePricing(venueId, rule);
  }

  if (access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "pricing_rule.created",
      targetType: "pricing_rule",
      targetId: rule.id,
      metadata: {
        name: rule.name,
        price: rule.price,
        status: rule.status,
        facilityId: resolvedFacilityId,
      },
    });
  }

  return fetchFormattedRule(rule.id, venueId);
};

// ─────────────────────────────────────────────────────────────
// updatePricingRule
// ─────────────────────────────────────────────────────────────
/**
 * Updates a pricing rule (partial). Scoped to venue.
 * If status changes to active, syncs to venue_pricing.
 */
export const updatePricingRule = async (ruleId, venueId, accessOrPatch, maybePatch) => {
  const isAccess = accessOrPatch && (accessOrPatch.staffAccountId || accessOrPatch.organisationId);
  const access = isAccess ? accessOrPatch : null;
  const { startTime, endTime, price, status, name, facilityId } = (isAccess ? maybePatch : accessOrPatch) || {};

  if (status && !VALID_STATUSES.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUSES.join(", ")}`), { status: 400 });
  }

  const nextStart = startTime ?? null;
  const nextEnd = endTime ?? null;
  const current = await venueDb`
    SELECT start_time, end_time, status, facility_id FROM pricing_rules
    WHERE id = ${ruleId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!current[0]) return null;

  let nextFacilityId = current[0].facility_id != null ? String(current[0].facility_id) : null;
  if (facilityId !== undefined) {
    nextFacilityId = facilityId ? String(facilityId).trim() : null;
    if (nextFacilityId) {
      const fac = await venueDb`
        SELECT id FROM facilities
        WHERE id = ${nextFacilityId} AND venue_id = ${venueId}
        LIMIT 1;
      `;
      if (!fac[0]) {
        throw Object.assign(new Error("Facility not found for this venue"), { status: 404 });
      }
    }
  }

  if (status === "active" || nextStart || nextEnd || facilityId !== undefined) {
    const candidate = {
      startTime: nextStart ?? current[0].start_time,
      endTime: nextEnd ?? current[0].end_time,
    };
    const willBeActive = status === "active" || (status == null && current[0].status === "active");
    if (willBeActive) {
      await assertNoActiveOverlap(venueId, candidate, {
        excludeRuleId: ruleId,
        excludeSlotStart: current[0].facility_id ? null : current[0].start_time,
        excludeSlotEnd: current[0].facility_id ? null : current[0].end_time,
        facilityId: nextFacilityId,
      });
    }
  }

  const rows = await venueDb`
    UPDATE pricing_rules
    SET
      name        = COALESCE(${name != null ? String(name).trim() : null}, name),
      facility_id = ${facilityId !== undefined ? nextFacilityId : current[0].facility_id},
      start_time  = COALESCE(${startTime ?? null}::time, start_time),
      end_time    = COALESCE(${endTime   ?? null}::time, end_time),
      price       = COALESCE(${price     ?? null},        price),
      status      = COALESCE(${status    ?? null},        status),
      active      = CASE WHEN ${status !== undefined} THEN (${status === "active"}) ELSE active END,
      updated_at  = NOW()
    WHERE  id       = ${ruleId}
      AND  venue_id = ${venueId}
    RETURNING id, venue_id, facility_id, name, start_time, end_time, price, status, active, created_at, updated_at;
  `;
  if (!rows[0]) return null;

  const rule = rows[0];
  const wasVenueWide = !current[0].facility_id;
  const isVenueWide = !rule.facility_id;
  if (wasVenueWide) {
    const stale = windowsToDeleteOnRuleChange(current[0], isVenueWide ? rule : { status: "draft" });
    for (const window of stale) {
      await deleteVenuePricingWindow(venueId, window.startTime, window.endTime);
    }
  }
  if (rule.status === "active" && isVenueWide) {
    await syncRuleToVenuePricing(venueId, rule);
  }

  if (access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "pricing_rule.updated",
      targetType: "pricing_rule",
      targetId: ruleId,
      metadata: { status: rule.status, price: rule.price, facilityId: nextFacilityId },
    });
  }

  return fetchFormattedRule(ruleId, venueId);
};

// ─────────────────────────────────────────────────────────────
// deactivatePricingRule  (soft, not hard delete — Rule 31)
// ─────────────────────────────────────────────────────────────
export const deactivatePricingRule = async (ruleId, venueId, access) => {
  const current = await venueDb`
    SELECT start_time, end_time, status FROM pricing_rules
    WHERE id = ${ruleId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  const rows = await venueDb`
    UPDATE pricing_rules
    SET    status = 'draft', active = false, updated_at = NOW()
    WHERE  id       = ${ruleId}
      AND  venue_id = ${venueId}
    RETURNING id;
  `;
  const stale = windowsToDeleteOnRuleChange(current[0], { status: "draft" });
  for (const window of stale) {
    await deleteVenuePricingWindow(venueId, window.startTime, window.endTime);
  }
  if (rows.length > 0 && access?.staffAccountId) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "pricing_rule.deactivated",
      targetType: "pricing_rule",
      targetId: ruleId,
    });
  }
  return rows.length > 0;
};

// ─────────────────────────────────────────────────────────────
// Direct venue_pricing CRUD (legacy slots used by PACEE)
// ─────────────────────────────────────────────────────────────

export const createPricingSlot = async (venueId, { startTime, endTime, price }) => {
  await assertNoActiveOverlap(venueId, { startTime, endTime });
  const rows = await venueDb`
    INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
    VALUES (${venueId}, ${startTime}::time, ${endTime}::time, ${price})
    RETURNING id, start_time, end_time, price;
  `;
  const r = rows[0];
  return { id: r.id, startTime: r.start_time, endTime: r.end_time, price: Number(r.price) };
};

export const updatePricingSlot = async (slotId, venueId, { startTime, endTime, price }) => {
  if (startTime != null || endTime != null) {
    const current = await venueDb`
      SELECT start_time, end_time FROM venue_pricing
      WHERE id = ${slotId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (current[0]) {
      await assertNoActiveOverlap(
        venueId,
        {
          startTime: startTime ?? current[0].start_time,
          endTime: endTime ?? current[0].end_time,
        },
        { excludeSlotId: slotId },
      );
    }
  }
  const rows = await venueDb`
    UPDATE venue_pricing
    SET
      start_time = COALESCE(${startTime ?? null}::time, start_time),
      end_time   = COALESCE(${endTime   ?? null}::time, end_time),
      price      = COALESCE(${price     ?? null},        price)
    WHERE  id       = ${slotId}
      AND  venue_id = ${venueId}
    RETURNING id, start_time, end_time, price;
  `;
  if (!rows[0]) return null;
  const r = rows[0];
  return { id: r.id, startTime: r.start_time, endTime: r.end_time, price: Number(r.price) };
};

export const deletePricingSlot = async (slotId, venueId) => {
  const rows = await venueDb`
    DELETE FROM venue_pricing
    WHERE id = ${slotId} AND venue_id = ${venueId}
    RETURNING id;
  `;
  return rows.length > 0;
};

// ─────────────────────────────────────────────────────────────
// Internal: syncRuleToVenuePricing
// ─────────────────────────────────────────────────────────────
/**
 * Syncs one active pricing_rule to venue_pricing.
 * Uses safe check-update-or-insert pattern for idempotency across all environments.
 * This is the mechanism by which VenueOS pricing flows to PACEE.
 */
const syncRuleToVenuePricing = async (venueId, rule) => {
  const sTime = rule.start_time || rule.startTime;
  const eTime = rule.end_time || rule.endTime;
  const priceVal = rule.price;

  const existing = await venueDb`
    SELECT id FROM venue_pricing
    WHERE venue_id = ${venueId}
      AND start_time = ${sTime}::time
      AND end_time   = ${eTime}::time
    LIMIT 1;
  `;

  if (existing[0]) {
    await venueDb`
      UPDATE venue_pricing
      SET price = ${priceVal}
      WHERE id = ${existing[0].id};
    `;
  } else {
    await venueDb`
      INSERT INTO venue_pricing (venue_id, start_time, end_time, price)
      VALUES (${venueId}, ${sTime}::time, ${eTime}::time, ${priceVal});
    `;
  }
};

const formatRule = (r) => ({
  id:           r.id,
  venueId:      r.venue_id,
  facilityId:   r.facility_id != null ? String(r.facility_id) : null,
  facilityName: r.facility_name ?? null,
  name:         r.name || `${r.start_time}–${r.end_time}`,
  startTime:    r.start_time,
  endTime:      r.end_time,
  price:        Number(r.price),
  status:       r.status,
  active:       r.active ?? (r.status === "active"),
  createdAt:    r.created_at,
  updatedAt:    r.updated_at,
});

const fetchFormattedRule = async (ruleId, venueId) => {
  const rows = await venueDb`
    SELECT
      pr.id, pr.venue_id, pr.name, pr.priority, pr.start_time, pr.end_time,
      pr.price, pr.status, pr.active, pr.created_at, pr.updated_at,
      pr.facility_id, f.name AS facility_name
    FROM pricing_rules pr
    LEFT JOIN facilities f ON f.id = pr.facility_id
    WHERE pr.id = ${ruleId} AND pr.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] ? formatRule(rows[0]) : null;
};

/**
 * ============================================================
 * VenueOS — Facilities Service
 * ============================================================
 *
 * DB queries for Facility and Facility Allocation management.
 *
 * Business rules enforced:
 *  - Facility status: active | inactive | archived
 *  - Inactive/archived facilities cannot receive new active allocations
 *  - Allocation kind: booking | block | maintenance | holiday
 *  - kind=booking requires booking_id; others require booking_id = NULL
 *  - Allocation status: active | cancelled
 *  - Overlapping active allocations for the same facility are rejected
 *    by the DB GiST exclusion → caught and returned as 409
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// Facilities
// ─────────────────────────────────────────────────────────────

/** Returns all facilities for a venue (active and inactive, not archived). */
export const getVenueFacilities = async (venueId) => {
  const rows = await venueDb`
    SELECT id, name, description, status, created_at, updated_at
    FROM   facilities
    WHERE  venue_id = ${venueId}
      AND  status  != 'archived'
    ORDER  BY name ASC;
  `;
  return rows.map((r) => ({
    id:          r.id,
    name:        r.name,
    description: r.description,
    status:      r.status,
    createdAt:   r.created_at,
  }));
};

/** Creates a new facility. Status defaults to active. */
export const createFacility = async (venueId, { name, description }) => {
  const rows = await venueDb`
    INSERT INTO facilities (venue_id, name, description, status)
    VALUES (${venueId}, ${name}, ${description ?? null}, 'active')
    RETURNING id, name, description, status, created_at;
  `;
  const r = rows[0];
  return { id: r.id, name: r.name, description: r.description, status: r.status, createdAt: r.created_at };
};

/** Updates a facility (name / description / status). No hard deletes. */
export const updateFacility = async (facilityId, venueId, { name, description, status }) => {
  const VALID_STATUSES = ["active", "inactive", "archived"];
  if (status && !VALID_STATUSES.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUSES.join(", ")}`), { status: 400 });
  }

  const rows = await venueDb`
    UPDATE facilities
    SET
      name        = COALESCE(${name        ?? null}, name),
      description = COALESCE(${description ?? null}, description),
      status      = COALESCE(${status      ?? null}, status),
      updated_at  = NOW()
    WHERE  id       = ${facilityId}
      AND  venue_id = ${venueId}
    RETURNING id, name, description, status, created_at;
  `;
  if (!rows[0]) return null;
  const r = rows[0];
  return { id: r.id, name: r.name, description: r.description, status: r.status, createdAt: r.created_at };
};

// ─────────────────────────────────────────────────────────────
// Facility Allocations
// ─────────────────────────────────────────────────────────────

/** Returns all active allocations for a facility on a given date. */
export const getFacilityAllocations = async (facilityId, date) => {
  const rows = await venueDb`
    SELECT
      fa.id, fa.kind, fa.status, fa.booking_id,
      fa.starts_at, fa.ends_at, fa.note
    FROM   facility_allocations fa
    WHERE  fa.facility_id = ${facilityId}
      AND  DATE(fa.starts_at) = ${date}::date
      AND  fa.status = 'active'
    ORDER  BY fa.starts_at ASC;
  `;
  return rows.map((r) => ({
    id:        r.id,
    kind:      r.kind,
    status:    r.status,
    bookingId: r.booking_id,
    startsAt:  r.starts_at,
    endsAt:    r.ends_at,
    note:      r.note,
  }));
};

/**
 * Creates a facility allocation.
 * Throws { status: 409, message } on overlap.
 * Throws { status: 400, message } on business rule violations.
 *
 * @param {number} facilityId
 * @param {{ kind, bookingId?, startsAt, endsAt, note? }} data
 */
export const createFacilityAllocation = async (facilityId, venueId, { kind, bookingId, startsAt, endsAt, note }) => {
  const VALID_KINDS = ["booking", "block", "maintenance", "holiday"];
  if (!VALID_KINDS.includes(kind)) {
    throw Object.assign(new Error(`kind must be one of: ${VALID_KINDS.join(", ")}`), { status: 400 });
  }
  if (kind === "booking" && !bookingId) {
    throw Object.assign(new Error("booking_id is required when kind=booking"), { status: 400 });
  }
  if (kind !== "booking" && bookingId) {
    throw Object.assign(new Error("booking_id must be null for non-booking allocations"), { status: 400 });
  }

  // Verify facility belongs to this venue and is active
  const facRows = await venueDb`
    SELECT status FROM facilities
    WHERE  id = ${facilityId} AND venue_id = ${venueId};
  `;
  if (!facRows[0]) throw Object.assign(new Error("Facility not found"), { status: 404 });
  if (facRows[0].status !== "active") {
    throw Object.assign(new Error("Cannot allocate an inactive or archived facility"), { status: 409 });
  }

  try {
    const rows = await venueDb`
      INSERT INTO facility_allocations
        (facility_id, kind, booking_id, starts_at, ends_at, status, note)
      VALUES
        (${facilityId}, ${kind}, ${bookingId ?? null}, ${startsAt}, ${endsAt}, 'active', ${note ?? null})
      RETURNING id, kind, status, booking_id, starts_at, ends_at, note;
    `;
    const r = rows[0];
    return {
      id:        r.id,
      kind:      r.kind,
      status:    r.status,
      bookingId: r.booking_id,
      startsAt:  r.starts_at,
      endsAt:    r.ends_at,
      note:      r.note,
    };
  } catch (err) {
    // GiST exclusion violation → 409
    if (err.code === "23P01" || (err.message && err.message.includes("exclusion"))) {
      throw Object.assign(
        new Error("Facility is already allocated for the requested time range."),
        { status: 409 }
      );
    }
    throw err;
  }
};

/** Cancels an active allocation (soft delete). */
export const cancelFacilityAllocation = async (allocationId, venueId) => {
  // Join through facilities to ensure venue ownership
  const rows = await venueDb`
    UPDATE facility_allocations fa
    SET    fa.status     = 'cancelled',
           fa.updated_at = NOW()
    FROM   facilities f
    WHERE  fa.id          = ${allocationId}
      AND  f.id           = fa.facility_id
      AND  f.venue_id     = ${venueId}
      AND  fa.status      = 'active'
    RETURNING fa.id;
  `;
  return rows.length > 0;
};

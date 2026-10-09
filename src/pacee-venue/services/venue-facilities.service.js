/**
 * ============================================================
 * VenueOS — Facilities Service
 * ============================================================
 *
 * facilities.sport_id is NOT NULL.
 * facility_allocations has no note / updated_at columns (009).
 */

import { venueDb } from "../../config/db-venue.js";

export const getVenueFacilities = async (venueId) => {
  const rows = await venueDb`
    SELECT id, name, description, status, sport_id, created_at, updated_at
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
    sportId:     r.sport_id,
    createdAt:   r.created_at,
  }));
};

export const createFacility = async (venueId, { name, description, sportId }) => {
  if (!sportId) {
    throw Object.assign(new Error("sportId is required"), { status: 400 });
  }

  const sport = await venueDb`
    SELECT 1 FROM venue_sports
    WHERE venue_id = ${venueId} AND sport_id = ${sportId}
    LIMIT 1;
  `;
  if (!sport[0]) {
    throw Object.assign(new Error("sportId must belong to this venue (venue_sports)"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO facilities (venue_id, sport_id, name, description, status, created_at, updated_at)
    VALUES (${venueId}, ${sportId}, ${name}, ${description ?? null}, 'active', NOW(), NOW())
    RETURNING id, name, description, status, sport_id, created_at;
  `;
  const r = rows[0];
  return {
    id:          r.id,
    name:        r.name,
    description: r.description,
    status:      r.status,
    sportId:     r.sport_id,
    createdAt:   r.created_at,
  };
};

export const updateFacility = async (facilityId, venueId, { name, description, status, sportId }) => {
  const VALID_STATUSES = ["active", "inactive", "archived"];
  if (status && !VALID_STATUSES.includes(status)) {
    throw Object.assign(new Error(`status must be one of: ${VALID_STATUSES.join(", ")}`), { status: 400 });
  }

  if (sportId != null) {
    const sport = await venueDb`
      SELECT 1 FROM venue_sports
      WHERE venue_id = ${venueId} AND sport_id = ${sportId}
      LIMIT 1;
    `;
    if (!sport[0]) {
      throw Object.assign(new Error("sportId must belong to this venue (venue_sports)"), { status: 400 });
    }
  }

  const rows = await venueDb`
    UPDATE facilities
    SET
      name        = COALESCE(${name        ?? null}, name),
      description = COALESCE(${description ?? null}, description),
      status      = COALESCE(${status      ?? null}, status),
      sport_id    = COALESCE(${sportId     ?? null}, sport_id),
      updated_at  = NOW()
    WHERE  id       = ${facilityId}
      AND  venue_id = ${venueId}
    RETURNING id, name, description, status, sport_id, created_at;
  `;
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    id:          r.id,
    name:        r.name,
    description: r.description,
    status:      r.status,
    sportId:     r.sport_id,
    createdAt:   r.created_at,
  };
};

export const deleteFacility = async (facilityId, venueId) => {
  const rows = await venueDb`
    UPDATE facilities
    SET status = 'archived', updated_at = NOW()
    WHERE id = ${facilityId} AND venue_id = ${venueId}
    RETURNING id;
  `;
  return rows[0] || null;
};

/** Venue-scoped allocations list (prevents IDOR). */
export const getFacilityAllocations = async (facilityId, venueId, date) => {
  const owned = await venueDb`
    SELECT id FROM facilities
    WHERE id = ${facilityId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!owned[0]) {
    throw Object.assign(new Error("Facility not found"), { status: 404 });
  }

  const rows = await venueDb`
    SELECT
      fa.id, fa.kind, fa.status, fa.booking_id,
      fa.starts_at, fa.ends_at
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
  }));
};

export const createFacilityAllocation = async (facilityId, venueId, { kind, bookingId, startsAt, endsAt }) => {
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

  const facRows = await venueDb`
    SELECT status FROM facilities
    WHERE  id = ${facilityId} AND venue_id = ${venueId};
  `;
  if (!facRows[0]) throw Object.assign(new Error("Facility not found"), { status: 404 });
  if (facRows[0].status !== "active") {
    throw Object.assign(new Error("Cannot allocate an inactive or archived facility"), { status: 409 });
  }

  if (bookingId) {
    const booking = await venueDb`
      SELECT id FROM bookings
      WHERE id = ${bookingId} AND venue_id = ${venueId}
      LIMIT 1;
    `;
    if (!booking[0]) {
      throw Object.assign(new Error("Booking not found for this venue"), { status: 400 });
    }
  }

  try {
    const rows = await venueDb`
      INSERT INTO facility_allocations
        (facility_id, kind, booking_id, starts_at, ends_at, status, created_at)
      VALUES
        (${facilityId}, ${kind}, ${bookingId ?? null}, ${startsAt}, ${endsAt}, 'active', NOW())
      RETURNING id, kind, status, booking_id, starts_at, ends_at;
    `;
    const r = rows[0];
    return {
      id:        r.id,
      kind:      r.kind,
      status:    r.status,
      bookingId: r.booking_id,
      startsAt:  r.starts_at,
      endsAt:    r.ends_at,
    };
  } catch (err) {
    if (err.code === "23P01" || (err.message && err.message.includes("exclusion"))) {
      throw Object.assign(
        new Error("Facility is already allocated for the requested time range."),
        { status: 409 }
      );
    }
    throw err;
  }
};

export const cancelFacilityAllocation = async (allocationId, venueId) => {
  const rows = await venueDb`
    UPDATE facility_allocations fa
    SET    status = 'cancelled'
    FROM   facilities f
    WHERE  fa.id          = ${allocationId}
      AND  f.id           = fa.facility_id
      AND  f.venue_id     = ${venueId}
      AND  fa.status      = 'active'
    RETURNING fa.id;
  `;
  return rows.length > 0;
};

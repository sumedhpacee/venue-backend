/**
 * ============================================================
 * VenueOS — Facilities Service
 * ============================================================
 *
 * facilities.sport_id is NOT NULL.
 * facility_allocations has no note / updated_at columns (009).
 */

import { venueDb } from "../../config/db-venue.js";

export function mapFacilityWriteError(err) {
  const message = err?.message || "";
  const uniqueName =
    err?.code === "23505" ||
    /facilities_venue_id_name_key/i.test(message) ||
    /duplicate key value violates unique constraint/i.test(message);
  if (!uniqueName) return err;
  return Object.assign(new Error("A facility with this name already exists for this venue"), {
    status: 409,
    code: "FACILITY_NAME_EXISTS",
  });
}

export const getVenueFacilities = async (venueId) => {
  const rows = await venueDb`
    SELECT 
      f.id, f.venue_id, f.sport_id, f.name, f.facility_type, f.environment,
      f.capacity, f.status, f.base_price, f.description, f.created_at, f.updated_at,
      s.name AS sport_name
    FROM   facilities f
    LEFT JOIN sports s ON s.id = f.sport_id
    WHERE  f.venue_id = ${venueId}
      AND  f.status  != 'archived'
    ORDER  BY f.created_at DESC, f.name ASC;
  `;
  return rows.map((r) => ({
    id: r.id,
    venueId: r.venue_id,
    name: r.name,
    description: r.description || "",
    status: r.status,
    sportId: r.sport_id,
    sportName: r.sport_name || "Multi-sport",
    facilityType: r.facility_type || "Court",
    environment: r.environment || "Indoor",
    capacity: r.capacity != null ? Number(r.capacity) : 4,
    basePrice: r.base_price != null ? Number(r.base_price) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
};

async function resolveSportId(venueId, { sportId, sport, sportName }) {
  let resolvedId = sportId ? Number(sportId) : null;

  // 1. If sport name passed (e.g. "Badminton", "Football", "Cricket", "Tennis")
  const targetName = (sportName || sport || "").trim();
  if (!resolvedId && targetName) {
    const matchedSport = await venueDb`
      SELECT id FROM sports 
      WHERE LOWER(name) = LOWER(${targetName})
      LIMIT 1;
    `;
    if (matchedSport[0]) {
      resolvedId = matchedSport[0].id;
    }
  }

  // 2. If still not resolved, check venue's existing venue_sports
  if (!resolvedId) {
    const venueSport = await venueDb`
      SELECT sport_id FROM venue_sports
      WHERE venue_id = ${venueId}
      LIMIT 1;
    `;
    if (venueSport[0]) {
      resolvedId = venueSport[0].sport_id;
    }
  }

  // 3. Fallback to first sport in DB or 1
  if (!resolvedId) {
    const firstSport = await venueDb`SELECT id FROM sports ORDER BY id ASC LIMIT 1;`;
    resolvedId = firstSport[0]?.id || 1;
  }

  // Ensure venue_sports mapping exists so queries remain consistent
  try {
    const exists = await venueDb`
      SELECT 1 FROM venue_sports WHERE venue_id = ${venueId} AND sport_id = ${resolvedId} LIMIT 1;
    `;
    if (!exists[0]) {
      await venueDb`
        INSERT INTO venue_sports (venue_id, sport_id) VALUES (${venueId}, ${resolvedId});
      `;
    }
  } catch {
    // Ignore duplicate key error if concurrent
  }

  return resolvedId;
}

export const createFacility = async (venueId, {
  name,
  description,
  sportId,
  sport,
  sportName,
  facilityType,
  environment,
  capacity,
  basePrice,
  status = "active",
}) => {
  const finalSportId = await resolveSportId(venueId, { sportId, sport, sportName });

  const normStatus = (status === "Open" || status === "active") ? "active" : "inactive";
  const normType = facilityType || "Court";
  const normEnv = environment ? String(environment).toLowerCase() : "indoor";
  const normCap = capacity != null && !isNaN(Number(capacity)) ? Number(capacity) : 4;
  const normPrice = basePrice != null && basePrice !== "" && !Number.isNaN(Number(basePrice))
    ? Number(basePrice)
    : null;

  let rows;
  try {
    rows = await venueDb`
      INSERT INTO facilities (
        venue_id, sport_id, name, description, status,
        facility_type, environment, capacity, base_price,
        created_at, updated_at
      )
      VALUES (
        ${venueId}, ${finalSportId}, ${name}, ${description ?? null}, ${normStatus},
        ${normType}, ${normEnv}, ${normCap}, ${normPrice},
        NOW(), NOW()
      )
      RETURNING id, venue_id, sport_id, name, description, status, facility_type, environment, capacity, base_price, created_at, updated_at;
    `;
  } catch (err) {
    throw mapFacilityWriteError(err);
  }
  const r = rows[0];

  const sportInfo = await venueDb`SELECT name FROM sports WHERE id = ${finalSportId} LIMIT 1;`;

  return {
    id: r.id,
    venueId: r.venue_id,
    name: r.name,
    description: r.description,
    status: r.status,
    sportId: r.sport_id,
    sportName: sportInfo[0]?.name || sportName || "Sport",
    facilityType: r.facility_type,
    environment: r.environment,
    capacity: r.capacity != null ? Number(r.capacity) : 4,
    basePrice: r.base_price != null ? Number(r.base_price) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

export const updateFacility = async (facilityId, venueId, {
  name,
  description,
  status,
  sportId,
  sport,
  sportName,
  facilityType,
  environment,
  capacity,
  basePrice,
}) => {
  let finalSportId = undefined;
  if (sportId != null || sport != null || sportName != null) {
    finalSportId = await resolveSportId(venueId, { sportId, sport, sportName });
  }

  let dbStatus = undefined;
  if (status) {
    const s = String(status).toLowerCase();
    dbStatus = (s === "open" || s === "active") ? "active" : (s === "closed" || s === "inactive") ? "inactive" : s === "archived" ? "archived" : "inactive";
  }

  const normCap = capacity != null && !isNaN(Number(capacity)) ? Number(capacity) : undefined;
  const normPrice = basePrice != null && !isNaN(Number(basePrice)) ? Number(basePrice) : undefined;
  const normEnv = environment ? String(environment).toLowerCase() : undefined;

  let rows;
  try {
    rows = await venueDb`
      UPDATE facilities
      SET
        name          = COALESCE(${name ?? null}, name),
        description   = COALESCE(${description ?? null}, description),
        status        = COALESCE(${dbStatus ?? null}, status),
        sport_id      = COALESCE(${finalSportId ?? null}, sport_id),
        facility_type = COALESCE(${facilityType ?? null}, facility_type),
        environment   = COALESCE(${normEnv ?? null}, environment),
        capacity      = COALESCE(${normCap ?? null}, capacity),
        base_price    = COALESCE(${normPrice ?? null}, base_price),
        updated_at    = NOW()
      WHERE  id       = ${facilityId}
        AND  venue_id = ${venueId}
      RETURNING id, venue_id, sport_id, name, description, status, facility_type, environment, capacity, base_price, created_at, updated_at;
    `;
  } catch (err) {
    throw mapFacilityWriteError(err);
  }
  if (!rows[0]) return null;
  const r = rows[0];

  const sportInfo = await venueDb`SELECT name FROM sports WHERE id = ${r.sport_id} LIMIT 1;`;

  return {
    id: r.id,
    venueId: r.venue_id,
    name: r.name,
    description: r.description,
    status: r.status,
    sportId: r.sport_id,
    sportName: sportInfo[0]?.name || "Sport",
    facilityType: r.facility_type,
    environment: r.environment,
    capacity: r.capacity != null ? Number(r.capacity) : 4,
    basePrice: r.base_price != null ? Number(r.base_price) : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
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
export const getFacilityAllocations = async (facilityId, venueId, date, db = venueDb) => {
  const owned = await db`
    SELECT id FROM facilities
    WHERE id = ${facilityId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!owned[0]) {
    throw Object.assign(new Error("Facility not found"), { status: 404 });
  }

  const rows = await db`
    SELECT
      fa.id, fa.kind, fa.status, fa.booking_id,
      fa.starts_at, fa.ends_at,
      closure.title       AS closure_title,
      closure.reason      AS closure_reason,
      closure.public_note AS closure_public_note
    FROM   facility_allocations fa
    LEFT JOIN LATERAL (
      SELECT c.title, c.reason, c.public_note
      FROM closures c
      WHERE c.allocation_id = fa.id
        AND c.venue_id = ${venueId}
      ORDER BY c.created_at DESC NULLS LAST, c.id DESC
      LIMIT 1
    ) closure ON true
    WHERE  fa.facility_id = ${facilityId}
      AND  fa.starts_at < (${date}::date + INTERVAL '1 day')
      AND  fa.ends_at > ${date}::date
      AND  fa.status = 'active'
    ORDER  BY fa.starts_at ASC;
  `;
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    bookingId: r.booking_id,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    closureTitle: r.closure_title ?? null,
    closureReason: r.closure_reason ?? null,
    closurePublicNote: r.closure_public_note ?? null,
  }));
};

export const createFacilityAllocation = async (
  facilityId,
  venueId,
  { kind, bookingId, startsAt, endsAt, title, reason, publicNote },
) => {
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

    const closureTitle = typeof title === "string" ? title.trim() : "";
    const closureReason = typeof reason === "string" ? reason.trim() : "";
    const closurePublicNote = typeof publicNote === "string" ? publicNote.trim() : "";
    if (kind !== "booking" && (closureTitle || closureReason || closurePublicNote)) {
      await venueDb`
        INSERT INTO closures (venue_id, allocation_id, title, reason, public_note, created_at)
        VALUES (
          ${venueId},
          ${r.id},
          ${closureTitle || null},
          ${closureReason || null},
          ${closurePublicNote || null},
          NOW()
        );
      `;
    }

    return {
      id: r.id,
      kind: r.kind,
      status: r.status,
      bookingId: r.booking_id,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      closureTitle: closureTitle || null,
      closureReason: closureReason || null,
      closurePublicNote: closurePublicNote || null,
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

/**
 * VenueOS — Events domain (Phase 7)
 * Tables: events, event_registrations
 */
import { venueDb } from "../../config/db-venue.js";
import { assertCustomerInVenue } from "./venue-customer-scope.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const STATUS_ARCHIVED = "archived";
const STATUS_CANCELLED = "cancelled";
const STATUS_REGISTRATION_OPEN = "registration_open";

const getRegistrationCountSql = () => venueDb`
  (
    SELECT COUNT(*)::int
    FROM event_registrations er
    WHERE er.event_id = e.id
      AND (er.status IS DISTINCT FROM ${STATUS_CANCELLED})
  )
`;


const formatEvent = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  sportId: r.sport_id,
  sportName: r.sport_name ?? null,
  allocationId: r.allocation_id,
  name: r.name,
  eventType: r.event_type,
  createdByStaffId: r.created_by_staff_id,
  capacity: r.capacity != null ? Number(r.capacity) : null,
  registrationCount: r.registration_count_derived != null
    ? Number(r.registration_count_derived)
    : 0,
  revenue: r.revenue != null ? Number(r.revenue) : null,
  status: r.status,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatRegistration = (r) => ({
  id: r.id,
  eventId: r.event_id,
  userId: r.user_id,
  guestCustomerId: r.guest_customer_id,
  customerName: r.customer_name ?? null,
  customerPhone: r.customer_phone ?? null,
  registeredAt: r.registered_at,
  status: r.status,
});

const getEventRow = async (eventId, venueId) => {
  const rows = await venueDb`
    SELECT
      e.*,
      s.name AS sport_name,
      ${getRegistrationCountSql()} AS registration_count_derived
    FROM events e
    LEFT JOIN sports s ON s.id = e.sport_id
    WHERE e.id = ${eventId} AND e.venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] || null;
};

const assertSportForVenue = async (venueId, sportId) => {
  if (sportId == null) return;
  const vs = await venueDb`
    SELECT 1 FROM venue_sports
    WHERE venue_id = ${venueId} AND sport_id = ${Number(sportId)}
    LIMIT 1;
  `;
  if (!vs[0]) {
    throw Object.assign(new Error("sportId must belong to this venue (venue_sports)"), { status: 400 });
  }
};

const assertAllocationForVenue = async (venueId, allocationId) => {
  if (!allocationId) return;
  const rows = await venueDb`
    SELECT fa.id
    FROM facility_allocations fa
    JOIN facilities f ON f.id = fa.facility_id
    WHERE fa.id = ${allocationId} AND f.venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("allocationId not found for this venue"), { status: 400 });
  }
};

const countActiveRegistrations = async (eventId) => {
  const rows = await venueDb`
    SELECT COUNT(*)::int AS c
    FROM event_registrations
    WHERE event_id = ${eventId}
      AND (status IS DISTINCT FROM ${STATUS_CANCELLED});
  `;
  return rows[0]?.c ?? 0;
};

const syncRegisteredCountCache = async (eventId) => {
  const count = await countActiveRegistrations(eventId);
  await venueDb`
    UPDATE events
    SET registered_count = ${count}, updated_at = NOW()
    WHERE id = ${eventId};
  `;
  return count;
};

export const listEvents = async (venueId, { status, includeArchived = false, limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT
      e.*,
      s.name AS sport_name,
      ${getRegistrationCountSql()} AS registration_count_derived
    FROM events e
    LEFT JOIN sports s ON s.id = e.sport_id
    WHERE e.venue_id = ${venueId}
      ${includeArchived ? venueDb`` : venueDb`AND (e.status IS DISTINCT FROM ${STATUS_ARCHIVED})`}
      ${status ? venueDb`AND e.status = ${status}` : venueDb``}
    ORDER BY e.created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatEvent);
};

export const getEvent = async (eventId, venueId) => {
  const row = await getEventRow(eventId, venueId);
  return row ? formatEvent(row) : null;
};

export const createEvent = async (venueId, access, {
  sportId, allocationId, name, eventType, capacity, revenue, status,
}) => {
  if (!name?.trim()) {
    throw Object.assign(new Error("name is required"), { status: 400 });
  }
  if (capacity != null && Number(capacity) < 1) {
    throw Object.assign(new Error("capacity must be >= 1 when set"), { status: 400 });
  }

  await assertSportForVenue(venueId, sportId);
  await assertAllocationForVenue(venueId, allocationId);

  const initialStatus = status ?? STATUS_REGISTRATION_OPEN;

  const rows = await venueDb`
    INSERT INTO events (
      venue_id, sport_id, allocation_id, name, event_type,
      created_by_staff_id, capacity, registered_count, revenue, status,
      created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${sportId != null ? Number(sportId) : null},
      ${allocationId ?? null},
      ${name.trim()},
      ${eventType ?? null},
      ${access.staffAccountId},
      ${capacity != null ? Number(capacity) : null},
      0,
      ${revenue != null ? Number(revenue) : null},
      ${initialStatus},
      NOW(), NOW()
    )
    RETURNING id;
  `;
  const eventId = rows[0].id;
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "event.created",
    targetType: "event",
    targetId: eventId,
  });
  return getEvent(eventId, venueId);
};

export const updateEvent = async (eventId, venueId, {
  sportId, allocationId, name, eventType, capacity, revenue, status,
}) => {
  const existing = await getEventRow(eventId, venueId);
  if (!existing) throw Object.assign(new Error("Event not found"), { status: 404 });
  if (existing.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Archived events cannot be edited"), { status: 409 });
  }

  if (sportId !== undefined) await assertSportForVenue(venueId, sportId);
  if (allocationId !== undefined) await assertAllocationForVenue(venueId, allocationId);
  if (capacity != null && Number(capacity) < 1) {
    throw Object.assign(new Error("capacity must be >= 1 when set"), { status: 400 });
  }

  await venueDb`
    UPDATE events SET
      sport_id = COALESCE(${sportId !== undefined ? (sportId != null ? Number(sportId) : null) : null}, sport_id),
      allocation_id = COALESCE(${allocationId !== undefined ? allocationId : null}, allocation_id),
      name = COALESCE(${name != null ? name.trim() : null}, name),
      event_type = COALESCE(${eventType !== undefined ? eventType : null}, event_type),
      capacity = COALESCE(${capacity != null ? Number(capacity) : null}, capacity),
      revenue = COALESCE(${revenue != null ? Number(revenue) : null}, revenue),
      status = COALESCE(${status ?? null}, status),
      updated_at = NOW()
    WHERE id = ${eventId} AND venue_id = ${venueId};
  `;
  return getEvent(eventId, venueId);
};

export const archiveEvent = async (eventId, venueId, access) => {
  const rows = await venueDb`
    UPDATE events
    SET status = ${STATUS_ARCHIVED}, updated_at = NOW()
    WHERE id = ${eventId} AND venue_id = ${venueId}
    RETURNING id;
  `;
  if (!rows[0]) throw Object.assign(new Error("Event not found"), { status: 404 });
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "event.archived",
    targetType: "event",
    targetId: eventId,
  });
  return getEvent(eventId, venueId);
};

export const listEventRegistrations = async (eventId, venueId) => {
  const event = await getEventRow(eventId, venueId);
  if (!event) throw Object.assign(new Error("Event not found"), { status: 404 });

  const rows = await venueDb`
    SELECT
      er.*,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM event_registrations er
    LEFT JOIN users u ON u.id = er.user_id
    LEFT JOIN guest_customers gc ON gc.id = er.guest_customer_id
    WHERE er.event_id = ${eventId}
    ORDER BY er.registered_at DESC NULLS LAST;
  `;
  return rows.map(formatRegistration);
};

export const registerForEvent = async (eventId, venueId, access, { userId, guestCustomerId }) => {
  const event = await getEventRow(eventId, venueId);
  if (!event) throw Object.assign(new Error("Event not found"), { status: 404 });
  if (event.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Cannot register for an archived event"), { status: 409 });
  }

  const cust = await assertCustomerInVenue(venueId, { userId, guestCustomerId });

  const dup = cust.userId
    ? await venueDb`
        SELECT id FROM event_registrations
        WHERE event_id = ${eventId}
          AND user_id = ${cust.userId}
          AND status IN ('active', 'registered')
        LIMIT 1;
      `
    : await venueDb`
        SELECT id FROM event_registrations
        WHERE event_id = ${eventId}
          AND guest_customer_id = ${cust.guestCustomerId}
          AND status IN ('active', 'registered')
        LIMIT 1;
      `;
  if (dup[0]) {
    throw Object.assign(
      new Error("Customer already has an active registration for this event"),
      { status: 409 }
    );
  }

  const activeCount = await countActiveRegistrations(eventId);
  if (event.capacity != null && activeCount >= Number(event.capacity)) {
    throw Object.assign(new Error("Event is at capacity"), { status: 409 });
  }

  const rows = await venueDb`
    INSERT INTO event_registrations (
      event_id, user_id, guest_customer_id, registered_at, status
    )
    VALUES (
      ${eventId},
      ${cust.userId},
      ${cust.guestCustomerId},
      NOW(),
      'registered'
    )
    RETURNING id;
  `;
  const registrationId = rows[0].id;
  await syncRegisteredCountCache(eventId);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "event_registration.created",
    targetType: "event_registration",
    targetId: registrationId,
    metadata: { eventId },
  });

  const full = await venueDb`
    SELECT
      er.*,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM event_registrations er
    LEFT JOIN users u ON u.id = er.user_id
    LEFT JOIN guest_customers gc ON gc.id = er.guest_customer_id
    WHERE er.id = ${registrationId}
    LIMIT 1;
  `;
  return formatRegistration(full[0]);
};

export const cancelEventRegistration = async (eventId, registrationId, venueId, access) => {
  const event = await getEventRow(eventId, venueId);
  if (!event) throw Object.assign(new Error("Event not found"), { status: 404 });

  const existing = await venueDb`
    SELECT id, status FROM event_registrations
    WHERE id = ${registrationId} AND event_id = ${eventId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Registration not found"), { status: 404 });
  }
  if (existing[0].status === STATUS_CANCELLED) {
    const full = await venueDb`
      SELECT
        er.*,
        COALESCE(u.display_name, gc.name) AS customer_name,
        COALESCE(u.phone, gc.phone) AS customer_phone
      FROM event_registrations er
      LEFT JOIN users u ON u.id = er.user_id
      LEFT JOIN guest_customers gc ON gc.id = er.guest_customer_id
      WHERE er.id = ${registrationId}
      LIMIT 1;
    `;
    return formatRegistration(full[0]);
  }

  await venueDb`
    UPDATE event_registrations
    SET status = ${STATUS_CANCELLED}
    WHERE id = ${registrationId} AND event_id = ${eventId};
  `;
  await syncRegisteredCountCache(eventId);
  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "event_registration.cancelled",
    targetType: "event_registration",
    targetId: registrationId,
    metadata: { eventId },
  });

  const full = await venueDb`
    SELECT
      er.*,
      COALESCE(u.display_name, gc.name) AS customer_name,
      COALESCE(u.phone, gc.phone) AS customer_phone
    FROM event_registrations er
    LEFT JOIN users u ON u.id = er.user_id
    LEFT JOIN guest_customers gc ON gc.id = er.guest_customer_id
    WHERE er.id = ${registrationId}
    LIMIT 1;
  `;
  return formatRegistration(full[0]);
};

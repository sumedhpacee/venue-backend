/**
 * ============================================================
 * VenueOS — Standalone venue bootstrap
 * ============================================================
 *
 * Creates on NEW_VENUE_DB_URL only:
 *   organisation → staff_account (firebase_uid)
 *   → owner role → venue → staff_assignment → venue_sports
 *
 * No PACEE DATABASE_URL writes.
 */

import { venueDb } from "../../config/db-venue.js";
import { grantAllPermissionsToRole, invalidateVenueAccessCache } from "./venue-access.service.js";
import { setStaffAuthCache } from "../../middleware/venue-auth.middleware.js";
import { applyDefaultPermissionsToRole } from "./venue-roles.service.js";
import { resolveOrganisationName } from "./venue-operational-setup.service.js";

const toTime = (value, fallback) => {
  if (!value) return fallback;
  return value.length === 5 ? `${value}:00` : value;
};

export const STAFF_ACCOUNT_REQUIRED_MESSAGE = "VenueOS staff account required";
export const STAFF_ACCOUNT_NOT_FOUND_MESSAGE =
  "No VenueOS account found for this email. Sign up first, or ask your admin for an invite.";

/**
 * Find an existing staff_accounts row by Firebase UID, or link a pre-provisioned
 * email row (invite). Does not insert.
 */
export const findOrLinkStaffAccount = async ({ firebaseUid, email, displayName, phone }) => {
  if (!firebaseUid) return null;

  const existing = await venueDb`
    SELECT id, display_name, email, phone, status, must_change_password
    FROM   staff_accounts
    WHERE  firebase_uid = ${firebaseUid}
    LIMIT  1;
  `;
  if (existing[0]) {
    const cur = existing[0];
    const shouldUpdate =
      (displayName && displayName !== cur.display_name) ||
      (email && email !== cur.email) ||
      (phone && phone !== cur.phone);

    if (!shouldUpdate) {
      setStaffAuthCache(firebaseUid, cur.id);
      return cur;
    }

    const rows = await venueDb`
      UPDATE staff_accounts
      SET
        display_name = COALESCE(${displayName ?? null}, display_name),
        email        = COALESCE(${email ?? null}, email),
        phone        = COALESCE(${phone ?? null}, phone),
        updated_at   = NOW()
      WHERE id = ${cur.id}
      RETURNING id, display_name, email, phone, status, must_change_password;
    `;
    setStaffAuthCache(firebaseUid, rows[0].id);
    return rows[0];
  }

  // Link by email if invite provisioned the row before first login sync
  if (email) {
    const byEmail = await venueDb`
      SELECT id, firebase_uid, display_name, email, phone, status, must_change_password
      FROM staff_accounts
      WHERE lower(email) = ${email.toLowerCase()}
      LIMIT 1;
    `;
    if (byEmail[0]) {
      const rows = await venueDb`
        UPDATE staff_accounts
        SET
          firebase_uid = COALESCE(firebase_uid, ${firebaseUid}),
          display_name = COALESCE(${displayName ?? null}, display_name),
          phone        = COALESCE(${phone ?? null}, phone),
          updated_at   = NOW()
        WHERE id = ${byEmail[0].id}
        RETURNING id, display_name, email, phone, status, must_change_password;
      `;
      setStaffAuthCache(firebaseUid, rows[0].id);
      return rows[0];
    }
  }

  return null;
};

/**
 * Ensure the Firebase user has a staff_accounts row.
 * createIfMissing=false: find/link only (login, /staff/me, session restore).
 * createIfMissing=true: insert a new row (register, invite provision, bootstrap).
 */
export const ensureStaffAccount = async ({
  firebaseUid,
  email,
  displayName,
  phone,
  createIfMissing = true,
}) => {
  const linked = await findOrLinkStaffAccount({ firebaseUid, email, displayName, phone });
  if (linked) return linked;

  if (!createIfMissing) {
    throw Object.assign(new Error(STAFF_ACCOUNT_NOT_FOUND_MESSAGE), {
      status: 403,
      code: "STAFF_ACCOUNT_REQUIRED",
    });
  }

  const rows = await venueDb`
    INSERT INTO staff_accounts (
      firebase_uid, display_name, email, phone, status, must_change_password, created_at, updated_at
    )
    VALUES (
      ${firebaseUid},
      ${displayName ?? null},
      ${email ?? null},
      ${phone ?? null},
      'active',
      false,
      NOW(),
      NOW()
    )
    RETURNING id, display_name, email, phone, status, must_change_password;
  `;
  setStaffAuthCache(firebaseUid, rows[0].id);
  return rows[0];
};

const staffVenuesCache = new Map();
const STAFF_VENUES_TTL = 60 * 1000; // 60s cache

export const invalidateStaffVenuesCache = (staffAccountId) => {
  if (staffAccountId) {
    staffVenuesCache.delete(staffAccountId);
  } else {
    staffVenuesCache.clear();
  }
};

/**
 * List venues this staff member can operate.
 */
export const listStaffVenues = async (staffAccountId) => {
  if (!staffAccountId) return [];

  const cached = staffVenuesCache.get(staffAccountId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.venues;
  }

  const rows = await venueDb`
    SELECT DISTINCT
      v.id, v.name, v.city, v.state, v.address, v.phone,
      v.open_time, v.close_time, v.venue_type, v.created_at
    FROM staff_assignments sa
    JOIN venues v ON v.id = sa.venue_id
    WHERE sa.staff_account_id = ${staffAccountId}
      AND sa.active = true
      AND sa.venue_id IS NOT NULL
      AND (sa.ends_at IS NULL OR sa.ends_at > NOW())
      AND v.deleted_at IS NULL
    ORDER BY v.created_at ASC;
  `;

  const venues = rows.map((r) => ({
    id:        r.id,
    name:      r.name,
    city:      r.city,
    state:     r.state,
    address:   r.address,
    phone:     r.phone,
    openTime:  r.open_time,
    closeTime: r.close_time,
    venueType: r.venue_type,
    createdAt: r.created_at,
  }));

  staffVenuesCache.set(staffAccountId, {
    venues,
    expiresAt: Date.now() + STAFF_VENUES_TTL,
  });

  return venues;
};

let sportsCache = null;
let sportsCacheExp = 0;

export const listSports = async () => {
  if (sportsCache && sportsCacheExp > Date.now()) {
    return sportsCache;
  }
  const rows = await venueDb`
    SELECT id, name FROM sports ORDER BY name ASC;
  `;
  const result = rows.map((r) => ({ id: r.id, name: r.name }));
  sportsCache = result;
  sportsCacheExp = Date.now() + 10 * 60 * 1000;
  return result;
};

/**
 * Create first organisation + venue for a VenueOS staff identity.
 */
export const bootstrapVenue = async ({
  firebaseUid,
  email,
  displayName,
  phone,
  name,
  organisationName,
  city,
  state,
  address,
  openTime,
  closeTime,
  venueType,
  description,
  sportIds = [],
}) => {
  if (!firebaseUid) {
    throw Object.assign(new Error("Firebase identity is required"), { status: 401 });
  }
  if (!name?.trim() || !city?.trim() || !address?.trim()) {
    throw Object.assign(new Error("name, city, and address are required"), { status: 400 });
  }

  const staff = await ensureStaffAccount({
    firebaseUid,
    email,
    displayName,
    phone,
  });

  // If staff already has a venue assignment, return existing venues (idempotent)
  const existingVenues = await listStaffVenues(staff.id);
  if (existingVenues.length > 0) {
    return {
      staffAccountId: staff.id,
      venue: existingVenues[0],
      venues: existingVenues,
      created: false,
    };
  }

  const orgName = resolveOrganisationName(organisationName, name);
  if (!orgName) {
    throw Object.assign(new Error("name, city, and address are required"), { status: 400 });
  }

  const orgRows = await venueDb`
    INSERT INTO organisations (name, status, created_at, updated_at)
    VALUES (${orgName}, 'active', NOW(), NOW())
    RETURNING id, name, status;
  `;
  const org = orgRows[0];

  const roleRows = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
    VALUES (${org.id}, 'owner', 'Organisation owner', true, NOW(), NOW())
    RETURNING id, name;
  `;
  const role = roleRows[0];
  await grantAllPermissionsToRole(role.id);

  // Default manager / finance / staff roles for invites (central defaults module)
  const mgr = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
    VALUES (${org.id}, 'manager', 'Venue manager', true, NOW(), NOW())
    RETURNING id;
  `;
  await applyDefaultPermissionsToRole(mgr[0].id, "manager");

  const fin = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
    VALUES (${org.id}, 'finance', 'Finance Team', true, NOW(), NOW())
    RETURNING id;
  `;
  await applyDefaultPermissionsToRole(fin[0].id, "finance");

  const stf = await venueDb`
    INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
    VALUES (${org.id}, 'staff', 'Venue staff', true, NOW(), NOW())
    RETURNING id;
  `;
  await applyDefaultPermissionsToRole(stf[0].id, "staff");

  const open  = toTime(openTime, "06:00:00");
  const close = toTime(closeTime, "22:00:00");
  // DB: venues.venue_type VARCHAR(10) CHECK (indoor|outdoor|both)
  const rawType = String(venueType ?? "").trim().toLowerCase();
  const type =
    rawType === "indoor" || rawType === "outdoor" || rawType === "both"
      ? rawType
      : "both";

  // Normal inserts rely on PostgreSQL atomic nextval('venues_id_seq').
  // If duplicate key collision (23505) occurs from past seed IDs, self-heal by advancing sequence and retrying once.
  const insertVenueRecord = async () => {
    return await venueDb`
      INSERT INTO venues (
        name, address, city, state, phone, description,
        open_time, close_time, venue_type, location, images, created_at, updated_at
      )
      VALUES (
        ${name.trim()},
        ${address.trim()},
        ${city.trim()},
        ${state ?? null},
        ${phone ?? null},
        ${description ?? null},
        ${open}::time,
        ${close}::time,
        ${type},
        POINT(0, 0),
        ARRAY[]::text[],
        NOW(),
        NOW()
      )
      RETURNING id, name, city, state, address, phone, open_time, close_time, venue_type, created_at;
    `;
  };

  let venueRows;
  try {
    venueRows = await insertVenueRecord();
  } catch (err) {
    if (err.code === "23505" || err.message?.includes("venues_pkey")) {
      await venueDb`SELECT setval('venues_id_seq', (SELECT COALESCE(MAX(id), 1) FROM venues), true)`.catch(() => {});
      venueRows = await insertVenueRecord();
    } else {
      throw err;
    }
  }
  const venue = venueRows[0];

  await venueDb`
    INSERT INTO staff_assignments (
      staff_account_id, organisation_id, venue_id, role_id,
      starts_at, active, created_at
    )
    VALUES (
      ${staff.id}, ${org.id}, ${venue.id}, ${role.id},
      NOW(), true, NOW()
    );
  `;

  const uniqueSportIds = [...new Set(
    (Array.isArray(sportIds) ? sportIds : [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id) && id > 0)
  )];

  for (const sportId of uniqueSportIds) {
    await venueDb`
      INSERT INTO venue_sports (venue_id, sport_id)
      VALUES (${venue.id}, ${sportId})
      ON CONFLICT DO NOTHING;
    `.catch(async () => {
      // Some schemas have no unique constraint — ignore duplicates manually
      await venueDb`
        INSERT INTO venue_sports (venue_id, sport_id)
        SELECT ${venue.id}, ${sportId}
        WHERE NOT EXISTS (
          SELECT 1 FROM venue_sports
          WHERE venue_id = ${venue.id} AND sport_id = ${sportId}
        );
      `;
    });
  }

  const formatted = {
    id:        venue.id,
    name:      venue.name,
    city:      venue.city,
    state:     venue.state,
    address:   venue.address,
    phone:     venue.phone,
    openTime:  venue.open_time,
    closeTime: venue.close_time,
    venueType: venue.venue_type,
    createdAt: venue.created_at,
  };

  invalidateStaffVenuesCache(staff.id);
  invalidateVenueAccessCache(staff.id);

  return {
    staffAccountId: staff.id,
    organisationId: org.id,
    venue: formatted,
    venues: [formatted],
    created: true,
  };
};

/**
 * ============================================================
 * PACEE-Venue — Staff Service
 * ============================================================
 *
 * DB queries for managing staff members attached to a venue.
 *
 * Schema reference (to be created when DB is set up):
 *   venue_staff (
 *     id          SERIAL PRIMARY KEY,
 *     venue_id    INTEGER REFERENCES venues(id),
 *     name        TEXT NOT NULL,
 *     role        TEXT NOT NULL,           -- 'manager' | 'attendant' | 'coach' etc.
 *     phone       TEXT,
 *     email       TEXT,
 *     is_active   BOOLEAN DEFAULT true,
 *     created_at  TIMESTAMPTZ DEFAULT NOW(),
 *     updated_at  TIMESTAMPTZ DEFAULT NOW()
 *   )
 *
 * Note: The actual table creation is handled in the DB migration
 * scripts — this service only performs CRUD operations.
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";

// ─────────────────────────────────────────────────────────────
// getVenueStaff
// ─────────────────────────────────────────────────────────────
/**
 * Returns all active staff for a venue.
 *
 * @param {number} venueId
 * @returns {Promise<object[]>}
 */
export const getVenueStaff = async (venueId) => {
  const rows = await venueDb`
    SELECT id, name, role, phone, email, is_active, created_at
    FROM   venue_staff
    WHERE  venue_id  = ${venueId}
      AND  is_active = true
    ORDER  BY name ASC;
  `;

  return rows.map((r) => ({
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  }));
};

// ─────────────────────────────────────────────────────────────
// addStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Adds a new staff member to the venue.
 *
 * @param {number} venueId
 * @param {{ name: string, role: string, phone?: string, email?: string }} data
 * @returns {Promise<object>} Created staff record
 */
export const addStaffMember = async (venueId, { name, role, phone, email }) => {
  const rows = await venueDb`
    INSERT INTO venue_staff (venue_id, name, role, phone, email)
    VALUES (${venueId}, ${name}, ${role}, ${phone ?? null}, ${email ?? null})
    RETURNING id, name, role, phone, email, is_active, created_at;
  `;

  const r = rows[0];
  return {
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  };
};

// ─────────────────────────────────────────────────────────────
// updateStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Updates a staff member's details (scoped to the venue).
 *
 * @param {number} staffId
 * @param {number} venueId
 * @param {{ name?: string, role?: string, phone?: string, email?: string }} data
 * @returns {Promise<object|null>}
 */
export const updateStaffMember = async (staffId, venueId, { name, role, phone, email }) => {
  const rows = await venueDb`
    UPDATE venue_staff
    SET
      name       = COALESCE(${name  ?? null}, name),
      role       = COALESCE(${role  ?? null}, role),
      phone      = COALESCE(${phone ?? null}, phone),
      email      = COALESCE(${email ?? null}, email),
      updated_at = NOW()
    WHERE id       = ${staffId}
      AND venue_id = ${venueId}
    RETURNING id, name, role, phone, email, is_active, created_at;
  `;

  if (!rows[0]) return null;

  const r = rows[0];
  return {
    id:        r.id,
    name:      r.name,
    role:      r.role,
    phone:     r.phone,
    email:     r.email,
    isActive:  r.is_active,
    createdAt: r.created_at,
  };
};

// ─────────────────────────────────────────────────────────────
// deactivateStaffMember
// ─────────────────────────────────────────────────────────────
/**
 * Soft-deletes a staff member by setting is_active = false.
 * We soft-delete so historical booking data isn't broken.
 *
 * @param {number} staffId
 * @param {number} venueId
 * @returns {Promise<boolean>} true if deactivated, false if not found
 */
export const deactivateStaffMember = async (staffId, venueId) => {
  const rows = await venueDb`
    UPDATE venue_staff
    SET    is_active = false, updated_at = NOW()
    WHERE  id       = ${staffId}
      AND  venue_id = ${venueId}
    RETURNING id;
  `;
  return rows.length > 0;
};

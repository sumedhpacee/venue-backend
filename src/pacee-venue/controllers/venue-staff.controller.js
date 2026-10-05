/**
 * ============================================================
 * PACEE-Venue — Staff Controller
 * ============================================================
 *
 * Handles HTTP requests for venue staff management.
 *
 * Routes handled (all prefixed with /api/v1/venue-dashboard/staff):
 *   GET    /        → listStaff
 *   POST   /        → addStaff
 *   PUT    /:id     → editStaff
 *   DELETE /:id     → removeStaff  (soft-delete)
 * ============================================================
 */

import { venueDb } from "../../config/db-venue.js";
import {
  getVenueStaff,
  addStaffMember,
  updateStaffMember,
  deactivateStaffMember,
}                         from "../services/venue-staff.service.js";

// ─────────────────────────────────────────────────────────────
// Helper: resolveVenueId
// ─────────────────────────────────────────────────────────────
const resolveVenueId = async (userId) => {
  const rows = await venueDb`
    SELECT id FROM venues WHERE owner_id = ${userId} AND deleted_at IS NULL LIMIT 1;
  `;
  return rows[0]?.id ?? null;
};

// ─────────────────────────────────────────────────────────────
// GET /staff
// ─────────────────────────────────────────────────────────────
/**
 * Returns all active staff for the venue.
 * Response: { staff: [{ id, name, role, phone, email, isActive }] }
 */
export const listStaff = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const staff = await getVenueStaff(venueId);
    return res.json({ staff });
  } catch (err) {
    console.error("List staff error:", err);
    return res.status(500).json({ error: err.message || "Failed to fetch staff" });
  }
};

// ─────────────────────────────────────────────────────────────
// POST /staff
// ─────────────────────────────────────────────────────────────
/**
 * Adds a new staff member.
 *
 * Body: { name: string, role: string, phone?: string, email?: string }
 * Response: { member: { id, name, role, ... } }
 */
export const addStaff = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const { name, role, phone, email } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Staff name is required" });
    }
    if (!role || !role.trim()) {
      return res.status(400).json({ error: "Staff role is required" });
    }

    const member = await addStaffMember(venueId, { name: name.trim(), role: role.trim(), phone, email });
    return res.status(201).json({ member });
  } catch (err) {
    console.error("Add staff error:", err);
    return res.status(500).json({ error: err.message || "Failed to add staff member" });
  }
};

// ─────────────────────────────────────────────────────────────
// PUT /staff/:id
// ─────────────────────────────────────────────────────────────
/**
 * Updates a staff member's details (partial update).
 * Response: { member: { id, name, role, ... } }
 */
export const editStaff = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const staffId = parseInt(req.params.id, 10);
    if (!Number.isFinite(staffId) || staffId < 1) {
      return res.status(400).json({ error: "Invalid staff ID" });
    }

    const { name, role, phone, email } = req.body;
    const member = await updateStaffMember(staffId, venueId, { name, role, phone, email });

    if (!member) return res.status(404).json({ error: "Staff member not found" });
    return res.json({ member });
  } catch (err) {
    console.error("Edit staff error:", err);
    return res.status(500).json({ error: err.message || "Failed to update staff member" });
  }
};

// ─────────────────────────────────────────────────────────────
// DELETE /staff/:id
// ─────────────────────────────────────────────────────────────
/**
 * Soft-deletes a staff member (sets is_active = false).
 * Response: { message: "Staff member removed" }
 */
export const removeStaff = async (req, res) => {
  try {
    const venueId = await resolveVenueId(req.userId);
    if (!venueId) return res.status(404).json({ error: "No venue found for this account." });

    const staffId = parseInt(req.params.id, 10);
    if (!Number.isFinite(staffId) || staffId < 1) {
      return res.status(400).json({ error: "Invalid staff ID" });
    }

    const removed = await deactivateStaffMember(staffId, venueId);
    if (!removed) return res.status(404).json({ error: "Staff member not found" });

    return res.json({ message: "Staff member removed successfully" });
  } catch (err) {
    console.error("Remove staff error:", err);
    return res.status(500).json({ error: err.message || "Failed to remove staff member" });
  }
};

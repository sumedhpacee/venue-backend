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

import { resolveVenueAccess } from "../services/venue-access.service.js";
import {
  getVenueStaff,
  addStaffMember,
  updateStaffMember,
  deactivateStaffMember,
}                         from "../services/venue-staff.service.js";

const resolve = async (req, res) => {
  const access = await resolveVenueAccess(req.staffAccountId, req.userId);
  if (!access) { res.status(404).json({ error: "No venue found for this account." }); return null; }
  return access;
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
    const access = await resolve(req, res); if (!access) return;
    const staff = await getVenueStaff(access.venueId);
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
    const access = await resolve(req, res); if (!access) return;
    const { name, role, phone, email } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Staff name is required" });
    if (!role?.trim()) return res.status(400).json({ error: "Staff role is required" });
    const member = await addStaffMember(access.venueId, { name: name.trim(), role: role.trim(), phone, email });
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
    const access = await resolve(req, res); if (!access) return;
    const staffId = parseInt(req.params.id, 10);
    if (!Number.isFinite(staffId) || staffId < 1) return res.status(400).json({ error: "Invalid staff ID" });
    const { name, role, phone, email } = req.body;
    const member = await updateStaffMember(staffId, access.venueId, { name, role, phone, email });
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
    const access = await resolve(req, res); if (!access) return;
    const staffId = parseInt(req.params.id, 10);
    if (!Number.isFinite(staffId) || staffId < 1) return res.status(400).json({ error: "Invalid staff ID" });
    const removed = await deactivateStaffMember(staffId, access.venueId);
    if (!removed) return res.status(404).json({ error: "Staff member not found" });
    return res.json({ message: "Staff member removed successfully" });
  } catch (err) {
    console.error("Remove staff error:", err);
    return res.status(500).json({ error: err.message || "Failed to remove staff member" });
  }
};

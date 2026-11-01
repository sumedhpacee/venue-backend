/**
 * VenueOS — Facilities Controller
 * Routes: /api/v1/venue-dashboard/facilities
 *
 *   GET    /                       → list facilities
 *   POST   /                       → create facility
 *   PUT    /:id                    → update facility (status/name/desc)
 *   GET    /:id/allocations        → list allocations for a date
 *   POST   /:id/allocations        → create allocation (409 on overlap)
 *   DELETE /:id/allocations/:allocId → cancel allocation
 */

import {
  getVenueFacilities,
  createFacility,
  updateFacility,
  deleteFacility,
  getFacilityAllocations,
  createFacilityAllocation,
  cancelFacilityAllocation,
} from "../services/venue-facilities.service.js";
import { writeAuditEvent } from "../services/venue-audit.service.js";
import { venueDb } from "../../config/db-venue.js";

const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

const getStaffAndOrg = async (access, req) => {
  let staffAccountId = access?.staffAccountId || req?.staffAccountId || null;
  let organisationId = access?.organisationId || null;

  if (!organisationId && access?.venueId) {
    try {
      const v = await venueDb`SELECT organisation_id FROM venues WHERE id = ${access.venueId} LIMIT 1`;
      if (v[0]?.organisation_id) organisationId = v[0].organisation_id;
    } catch {
      /* ignore lookup failure */
    }
  }

  if ((!staffAccountId || !organisationId) && access?.venueId) {
    try {
      const a = await venueDb`
        SELECT staff_account_id, organisation_id 
        FROM staff_assignments 
        WHERE venue_id = ${access.venueId} AND active = true 
        ORDER BY created_at DESC 
        LIMIT 1
      `;
      if (a[0]) {
        if (!staffAccountId) staffAccountId = a[0].staff_account_id;
        if (!organisationId) organisationId = a[0].organisation_id;
      }
    } catch {
      /* ignore lookup failure */
    }
  }

  if (!staffAccountId && organisationId) {
    try {
      const s = await venueDb`
        SELECT staff_account_id 
        FROM staff_assignments 
        WHERE organisation_id = ${organisationId} 
        LIMIT 1
      `;
      if (s[0]) staffAccountId = s[0].staff_account_id;
    } catch {
      /* ignore lookup failure */
    }
  }

  return { staffAccountId, organisationId };
};

export const listFacilities = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilities = await getVenueFacilities(access.venueId);
    return res.json({ facilities });
  } catch (err) {
    console.error("listFacilities error:", err);
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const addFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const {
      name,
      description,
      sportId,
      sport,
      sportName,
      facilityType,
      environment,
      capacity,
      basePrice,
      status,
    } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Facility name is required" });

    const facility = await createFacility(access.venueId, {
      name: name.trim(),
      description,
      sportId: sportId != null ? Number(sportId) : undefined,
      sport,
      sportName,
      facilityType,
      environment,
      capacity,
      basePrice,
      status,
    });

    try {
      const { staffAccountId, organisationId } = await getStaffAndOrg(access, req);
      if (staffAccountId && organisationId) {
        await writeAuditEvent({
          staffAccountId,
          organisationId,
          venueId: access.venueId,
          action: "facility.created",
          targetType: "facility",
          targetId: String(facility.id),
          metadata: {
            name: facility.name,
            sportId: facility.sportId,
            sportName: facility.sportName,
            facilityType: facility.facilityType,
            capacity: facility.capacity,
            basePrice: facility.basePrice,
          },
        });
      }
    } catch (auditErr) {
      console.warn("Facility creation audit logging non-fatal error:", auditErr);
    }

    return res.status(201).json({ facility });
  } catch (err) {
    console.error("addFacility error:", err);
    if (err.code === "23505") {
      return res.status(409).json({ error: "A facility with this name already exists at this venue." });
    }
    if (err.code === "23503") {
      return res.status(400).json({ error: "Invalid venue or sport reference." });
    }
    if (err.code === "22P02") {
      return res.status(400).json({ error: "Invalid facility input data format." });
    }
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const editFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilityId = req.params.id;
    const {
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
    } = req.body;

    const facility = await updateFacility(facilityId, access.venueId, {
      name,
      description,
      status,
      sportId: sportId != null ? Number(sportId) : undefined,
      sport,
      sportName,
      facilityType,
      environment,
      capacity,
      basePrice,
    });
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    try {
      const { staffAccountId, organisationId } = await getStaffAndOrg(access, req);
      if (staffAccountId && organisationId) {
        await writeAuditEvent({
          staffAccountId,
          organisationId,
          venueId: access.venueId,
          action: "facility.updated",
          targetType: "facility",
          targetId: String(facilityId),
          metadata: {
            name: facility.name,
            status: facility.status,
            sportName: facility.sportName,
            basePrice: facility.basePrice,
          },
        });
      }
    } catch (auditErr) {
      console.warn("Facility update audit logging non-fatal error:", auditErr);
    }

    return res.json({ facility });
  } catch (err) {
    console.error("editFacility error:", err);
    if (err.code === "23505") {
      return res.status(409).json({ error: "A facility with this name already exists at this venue." });
    }
    if (err.code === "23503") {
      return res.status(400).json({ error: "Invalid venue or sport reference." });
    }
    if (err.code === "22P02") {
      return res.status(400).json({ error: "Invalid facility input data format." });
    }
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const removeFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facility = await deleteFacility(req.params.id, access.venueId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    try {
      const { staffAccountId, organisationId } = await getStaffAndOrg(access, req);
      if (staffAccountId && organisationId) {
        await writeAuditEvent({
          staffAccountId,
          organisationId,
          venueId: access.venueId,
          action: "facility.archived",
          targetType: "facility",
          targetId: String(req.params.id),
          metadata: { facilityId: req.params.id },
        });
      }
    } catch (auditErr) {
      console.warn("Facility removal audit logging non-fatal error:", auditErr);
    }

    return res.json({ message: "Facility removed", id: req.params.id });
  } catch (err) {
    console.error("removeFacility error:", err);
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const listAllocations = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilityId = req.params.id;
    const date       = req.query.date;
    if (!date) return res.status(400).json({ error: "Query param 'date' (YYYY-MM-DD) is required" });
    const allocations = await getFacilityAllocations(facilityId, access.venueId, date);
    return res.json({ allocations });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const addAllocation = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilityId = req.params.id;
    const { kind, bookingId, startsAt, endsAt } = req.body;
    if (!kind || !startsAt || !endsAt) {
      return res.status(400).json({ error: "kind, startsAt, endsAt are required" });
    }
    const allocation = await createFacilityAllocation(facilityId, access.venueId, {
      kind, bookingId, startsAt, endsAt,
    });

    if (access.staffAccountId && access.organisationId) {
      await writeAuditEvent({
        staffAccountId: access.staffAccountId,
        organisationId: access.organisationId,
        venueId: access.venueId,
        action: "allocation.created",
        targetType: "facility_allocation",
        targetId: String(allocation.id),
        metadata: { kind, startsAt, endsAt },
      });
    }

    return res.status(201).json({ allocation });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const removeAllocation = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const cancelled = await cancelFacilityAllocation(req.params.allocId, access.venueId);
    if (!cancelled) return res.status(404).json({ error: "Allocation not found or already cancelled" });

    if (access.staffAccountId && access.organisationId) {
      await writeAuditEvent({
        staffAccountId: access.staffAccountId,
        organisationId: access.organisationId,
        venueId: access.venueId,
        action: "allocation.cancelled",
        targetType: "facility_allocation",
        targetId: String(req.params.allocId),
      });
    }

    return res.json({ message: "Allocation cancelled" });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

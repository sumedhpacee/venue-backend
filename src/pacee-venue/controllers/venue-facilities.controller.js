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


const resolve = (req, res) => {
  if (!req.venueAccess) {
    res.status(404).json({ error: "No venue found for this account." });
    return null;
  }
  return req.venueAccess;
};

export const listFacilities = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilities = await getVenueFacilities(access.venueId);
    return res.json({ facilities });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const addFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const { name, description, sportId } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Facility name is required" });
    if (sportId == null) return res.status(400).json({ error: "sportId is required" });
    const facility = await createFacility(access.venueId, {
      name: name.trim(),
      description,
      sportId: Number(sportId),
    });

    if (access.staffAccountId && access.organisationId) {
      await writeAuditEvent({
        staffAccountId: access.staffAccountId,
        organisationId: access.organisationId,
        venueId: access.venueId,
        action: "facility.created",
        targetType: "facility",
        targetId: String(facility.id),
        metadata: { name: facility.name, sportId },
      });
    }

    return res.status(201).json({ facility });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const editFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facilityId = req.params.id;
    const { name, description, status, sportId } = req.body;
    const facility = await updateFacility(facilityId, access.venueId, {
      name,
      description,
      status,
      sportId: sportId != null ? Number(sportId) : undefined,
    });
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    if (access.staffAccountId && access.organisationId) {
      await writeAuditEvent({
        staffAccountId: access.staffAccountId,
        organisationId: access.organisationId,
        venueId: access.venueId,
        action: "facility.updated",
        targetType: "facility",
        targetId: String(facilityId),
        metadata: { name, status },
      });
    }

    return res.json({ facility });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
};

export const removeFacility = async (req, res) => {
  try {
    const access = await resolve(req, res); if (!access) return;
    const facility = await deleteFacility(req.params.id, access.venueId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    if (access.staffAccountId && access.organisationId) {
      await writeAuditEvent({
        staffAccountId: access.staffAccountId,
        organisationId: access.organisationId,
        venueId: access.venueId,
        action: "facility.archived",
        targetType: "facility",
        targetId: String(req.params.id),
      });
    }

    return res.json({ message: "Facility removed", id: req.params.id });
  } catch (err) {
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

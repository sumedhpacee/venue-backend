/**
 * VenueOS — Campaigns domain (Phase 10 Growth)
 * Table: campaigns (credits_used is not synced with ledgers — deferred)
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const STATUS_ARCHIVED = "archived";

const formatCampaign = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  createdByStaffId: r.created_by_staff_id ?? null,
  name: r.name ?? null,
  objective: r.objective ?? null,
  audience: r.audience ?? null,
  channel: r.channel ?? null,
  startDate: r.start_date ?? null,
  endDate: r.end_date ?? null,
  budget: r.budget != null ? Number(r.budget) : null,
  creditsUsed: r.credits_used != null ? Number(r.credits_used) : null,
  description: r.description ?? null,
  status: r.status ?? null,
  createdAt: r.created_at ?? null,
  updatedAt: r.updated_at ?? null,
});

const getCampaignRow = async (campaignId, venueId) => {
  const rows = await venueDb`
    SELECT * FROM campaigns
    WHERE id = ${campaignId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  return rows[0] || null;
};

export const listCampaigns = async (venueId, { status, includeArchived = false, limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT * FROM campaigns
    WHERE venue_id = ${venueId}
      ${includeArchived ? venueDb`` : venueDb`AND (status IS DISTINCT FROM ${STATUS_ARCHIVED})`}
      ${status ? venueDb`AND status = ${status}` : venueDb``}
    ORDER BY created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatCampaign);
};

export const getCampaign = async (campaignId, venueId) => {
  const row = await getCampaignRow(campaignId, venueId);
  return row ? formatCampaign(row) : null;
};

export const createCampaign = async (venueId, access, body = {}) => {
  const {
    name,
    objective,
    audience,
    channel,
    startDate,
    endDate,
    budget,
    creditsUsed,
    description,
    status,
  } = body;

  if (!name?.trim()) {
    throw Object.assign(new Error("name is required"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO campaigns (
      venue_id, created_by_staff_id, name, objective, audience, channel,
      start_date, end_date, budget, credits_used, description, status,
      created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${access.staffAccountId},
      ${name.trim()},
      ${objective ?? null},
      ${audience ?? null},
      ${channel ?? null},
      ${startDate ?? null},
      ${endDate ?? null},
      ${budget != null ? Number(budget) : null},
      ${creditsUsed != null ? Number(creditsUsed) : null},
      ${description ?? null},
      ${status ?? null},
      NOW(),
      NOW()
    )
    RETURNING id;
  `;
  const campaignId = rows[0].id;

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "campaign.created",
    targetType: "campaign",
    targetId: campaignId,
  });

  return getCampaign(campaignId, venueId);
};

export const updateCampaign = async (campaignId, venueId, patch = {}) => {
  const existing = await getCampaignRow(campaignId, venueId);
  if (!existing) {
    throw Object.assign(new Error("Campaign not found"), { status: 404 });
  }
  if (existing.status === STATUS_ARCHIVED) {
    throw Object.assign(new Error("Archived campaigns cannot be edited"), { status: 409 });
  }

  const {
    name,
    objective,
    audience,
    channel,
    startDate,
    endDate,
    budget,
    creditsUsed,
    description,
    status,
  } = patch;

  await venueDb`
    UPDATE campaigns SET
      name = COALESCE(${name != null ? name.trim() : null}, name),
      objective = COALESCE(${objective !== undefined ? objective : null}, objective),
      audience = COALESCE(${audience !== undefined ? audience : null}, audience),
      channel = COALESCE(${channel !== undefined ? channel : null}, channel),
      start_date = COALESCE(${startDate !== undefined ? startDate : null}, start_date),
      end_date = COALESCE(${endDate !== undefined ? endDate : null}, end_date),
      budget = COALESCE(${budget != null ? Number(budget) : null}, budget),
      credits_used = COALESCE(${creditsUsed != null ? Number(creditsUsed) : null}, credits_used),
      description = COALESCE(${description !== undefined ? description : null}, description),
      status = COALESCE(${status !== undefined ? status : null}, status),
      updated_at = NOW()
    WHERE id = ${campaignId} AND venue_id = ${venueId};
  `;

  return getCampaign(campaignId, venueId);
};

export const archiveCampaign = async (campaignId, venueId, access) => {
  const rows = await venueDb`
    UPDATE campaigns
    SET status = ${STATUS_ARCHIVED}, updated_at = NOW()
    WHERE id = ${campaignId} AND venue_id = ${venueId}
    RETURNING id;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("Campaign not found"), { status: 404 });
  }

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "campaign.archived",
    targetType: "campaign",
    targetId: campaignId,
  });

  return getCampaign(campaignId, venueId);
};

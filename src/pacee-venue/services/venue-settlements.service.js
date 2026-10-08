/**
 * VenueOS — Settlements (Phase 8 Finance)
 */

import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const ALLOWED_CREATE_STATUSES = new Set(["scheduled", "processing"]);

const formatSettlement = (r) => ({
  id:               r.id,
  venueId:          r.venue_id,
  bankAccountId:    r.bank_account_id ?? null,
  periodStart:      r.period_start ?? null,
  periodEnd:        r.period_end ?? null,
  grossAmount:      r.gross_amount != null ? Number(r.gross_amount) : null,
  commissionAmount: r.commission_amount != null ? Number(r.commission_amount) : null,
  gatewayFee:       r.gateway_fee != null ? Number(r.gateway_fee) : null,
  netAmount:        r.net_amount != null ? Number(r.net_amount) : null,
  status:           r.status ?? null,
  utr:              r.utr ?? null,
  paidAt:           r.paid_at ?? null,
  createdAt:        r.created_at ?? null,
  updatedAt:        r.updated_at ?? null,
});

const assertBankAccountForVenue = async (bankAccountId, venueId) => {
  if (!bankAccountId) return;
  const rows = await venueDb`
    SELECT id FROM venue_bank_accounts
    WHERE id = ${bankAccountId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) {
    throw Object.assign(new Error("Bank account not found for this venue."), { status: 400 });
  }
};

const computeNetAmount = (gross, commission, gateway, netProvided) => {
  if (netProvided != null && netProvided !== "") return Number(netProvided);
  const g = Number(gross ?? 0);
  const c = Number(commission ?? 0);
  const f = Number(gateway ?? 0);
  return g - c - f;
};

export const listSettlements = async (venueId, { limit = 50, offset = 0 } = {}) => {
  const rows = await venueDb`
    SELECT *
    FROM   settlements
    WHERE  venue_id = ${venueId}
    ORDER  BY created_at DESC NULLS LAST
    LIMIT  ${limit} OFFSET ${offset};
  `;
  return rows.map(formatSettlement);
};

export const getSettlement = async (settlementId, venueId) => {
  const rows = await venueDb`
    SELECT * FROM settlements
    WHERE id = ${settlementId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) return null;
  return formatSettlement(rows[0]);
};

export const createSettlement = async (venueId, access, body = {}) => {
  const {
    bankAccountId,
    periodStart,
    periodEnd,
    grossAmount,
    commissionAmount,
    gatewayFee,
    netAmount,
    status = "scheduled",
    utr,
  } = body;

  if (!ALLOWED_CREATE_STATUSES.has(status)) {
    throw Object.assign(
      new Error("status must be 'scheduled' or 'processing' on create."),
      { status: 400 }
    );
  }

  await assertBankAccountForVenue(bankAccountId ?? null, venueId);

  const net = computeNetAmount(grossAmount, commissionAmount, gatewayFee, netAmount);

  const rows = await venueDb`
    INSERT INTO settlements (
      venue_id, bank_account_id, period_start, period_end,
      gross_amount, commission_amount, gateway_fee, net_amount,
      status, utr, created_at, updated_at
    )
    VALUES (
      ${venueId},
      ${bankAccountId ?? null},
      ${periodStart ?? null},
      ${periodEnd ?? null},
      ${grossAmount != null ? Number(grossAmount) : null},
      ${commissionAmount != null ? Number(commissionAmount) : null},
      ${gatewayFee != null ? Number(gatewayFee) : null},
      ${net},
      ${status},
      ${utr ?? null},
      NOW(),
      NOW()
    )
    RETURNING *;
  `;
  const settlement = formatSettlement(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action:         "settlement.created",
      targetType:     "settlement",
      targetId:       settlement.id,
      metadata:       { status: settlement.status },
    });
  }

  return settlement;
};

export const updateSettlement = async (settlementId, venueId, patch = {}) => {
  const existing = await getSettlement(settlementId, venueId);
  if (!existing) {
    throw Object.assign(new Error("Settlement not found"), { status: 404 });
  }

  if (patch.bankAccountId !== undefined) {
    await assertBankAccountForVenue(patch.bankAccountId ?? null, venueId);
  }

  const amountsTouched =
    patch.grossAmount !== undefined ||
    patch.commissionAmount !== undefined ||
    patch.gatewayFee !== undefined ||
    patch.netAmount !== undefined;

  const gross =
    patch.grossAmount !== undefined ? Number(patch.grossAmount) : existing.grossAmount;
  const commission =
    patch.commissionAmount !== undefined
      ? Number(patch.commissionAmount)
      : existing.commissionAmount;
  const gateway =
    patch.gatewayFee !== undefined ? Number(patch.gatewayFee) : existing.gatewayFee;

  let net = existing.netAmount;
  if (amountsTouched) {
    net =
      patch.netAmount !== undefined
        ? Number(patch.netAmount)
        : computeNetAmount(gross, commission, gateway, null);
  }

  const rows = await venueDb`
    UPDATE settlements SET
      bank_account_id    = COALESCE(${patch.bankAccountId !== undefined ? patch.bankAccountId : null}, bank_account_id),
      period_start       = COALESCE(${patch.periodStart !== undefined ? patch.periodStart : null}, period_start),
      period_end         = COALESCE(${patch.periodEnd !== undefined ? patch.periodEnd : null}, period_end),
      gross_amount       = COALESCE(${patch.grossAmount !== undefined ? Number(patch.grossAmount) : null}, gross_amount),
      commission_amount  = COALESCE(${patch.commissionAmount !== undefined ? Number(patch.commissionAmount) : null}, commission_amount),
      gateway_fee        = COALESCE(${patch.gatewayFee !== undefined ? Number(patch.gatewayFee) : null}, gateway_fee),
      net_amount         = COALESCE(${amountsTouched ? net : null}, net_amount),
      status             = COALESCE(${patch.status !== undefined ? patch.status : null}, status),
      utr                = COALESCE(${patch.utr !== undefined ? patch.utr : null}, utr),
      paid_at            = COALESCE(${patch.paidAt !== undefined ? patch.paidAt : null}, paid_at),
      updated_at         = NOW()
    WHERE id = ${settlementId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatSettlement(rows[0]);
};

export const markSettlementPaid = async (settlementId, venueId, { utr } = {}) => {
  const existing = await getSettlement(settlementId, venueId);
  if (!existing) {
    throw Object.assign(new Error("Settlement not found"), { status: 404 });
  }

  const rows = await venueDb`
    UPDATE settlements SET
      status     = 'paid',
      paid_at    = NOW(),
      utr        = COALESCE(${utr !== undefined ? utr : null}, utr),
      updated_at = NOW()
    WHERE id = ${settlementId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatSettlement(rows[0]);
};

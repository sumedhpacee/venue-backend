/**
 * VenueOS — Growth credit ledger (Phase 10 Growth)
 * Table: growth_credit_ledger (append-only; corrections via compensating rows)
 */
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const formatEntry = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  staffAccountId: r.staff_account_id ?? null,
  amount: r.amount != null ? Number(r.amount) : null,
  entryType: r.entry_type ?? null,
  referenceType: r.reference_type ?? null,
  referenceId: r.reference_id ?? null,
  description: r.description ?? null,
  createdAt: r.created_at ?? null,
});

export const getGrowthCredits = async (venueId, { limit = 100, offset = 0 } = {}) => {
  const balanceRows = await venueDb`
    SELECT COALESCE(SUM(amount), 0)::numeric AS balance
    FROM growth_credit_ledger
    WHERE venue_id = ${venueId};
  `;
  const balance = Number(balanceRows[0]?.balance ?? 0);

  const rows = await venueDb`
    SELECT *
    FROM growth_credit_ledger
    WHERE venue_id = ${venueId}
    ORDER BY created_at DESC NULLS LAST, id DESC
    LIMIT ${limit} OFFSET ${offset};
  `;

  return {
    balance,
    entries: rows.map(formatEntry),
  };
};

export const postGrowthCreditEntry = async (venueId, access, body = {}) => {
  const { amount, entryType, referenceType, referenceId, description } = body;

  if (amount == null || amount === "") {
    throw Object.assign(new Error("amount is required"), { status: 400 });
  }
  const amountNum = Number(amount);
  if (Number.isNaN(amountNum)) {
    throw Object.assign(new Error("amount must be a number"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO growth_credit_ledger (
      venue_id, staff_account_id, amount, entry_type,
      reference_type, reference_id, description, created_at
    )
    VALUES (
      ${venueId},
      ${access.staffAccountId},
      ${amountNum},
      ${entryType ?? null},
      ${referenceType ?? null},
      ${referenceId ?? null},
      ${description ?? null},
      NOW()
    )
    RETURNING *;
  `;
  const entry = formatEntry(rows[0]);

  await writeAuditEvent({
    staffAccountId: access.staffAccountId,
    organisationId: access.organisationId,
    venueId,
    action: "growth_credit.posted",
    targetType: "growth_credit_ledger",
    targetId: entry.id,
    metadata: { amount: entry.amount, entryType: entry.entryType },
  });

  return entry;
};

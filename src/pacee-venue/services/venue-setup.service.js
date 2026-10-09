/**
 * VenueOS — Venue Setup (Phase 9)
 * Tables: venue_hours, venue_settings, venue_policies, venue_legal_entities, venue_bank_accounts
 *
 * venue_hours is the VenueOS weekly schedule only — we do NOT sync or write venues.open_time / close_time.
 */
import crypto from "node:crypto";
import { venueDb } from "../../config/db-venue.js";
import { writeAuditEvent } from "./venue-audit.service.js";

const bankEncryptionKey = () => {
  const secret = process.env.VENUE_BANK_ENCRYPTION_KEY || process.env.NEW_VENUE_DB_URL;
  if (!secret) {
    throw Object.assign(new Error("Bank account encryption is not configured"), { status: 503 });
  }
  return crypto.createHash("sha256").update(secret).digest();
};

const encryptAccountNumber = (accountNumber) => {
  const plain = String(accountNumber).replace(/\s/g, "");
  if (!plain) {
    throw Object.assign(new Error("accountNumber is required"), { status: 400 });
  }
  const last4 = plain.slice(-4);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", bankEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    last4,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: enc.toString("base64"),
  });
};

const parseAccountPayload = (stored) => {
  if (!stored) return { last4: null };
  try {
    const p = JSON.parse(stored);
    return { last4: p.last4 ?? null };
  } catch {
    return { last4: null };
  }
};

const normalizeTime = (value) => {
  if (value == null || value === "") return null;
  const s = String(value).trim();
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (!m) {
    throw Object.assign(new Error(`Invalid time: ${value}`), { status: 400 });
  }
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) {
    throw Object.assign(new Error(`Invalid time: ${value}`), { status: 400 });
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
};

const timeToMinutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const formatTimeForJson = (t) => {
  if (t == null) return null;
  const s = String(t);
  return s.length >= 5 ? s.slice(0, 5) : s;
};

const formatHour = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  dayOfWeek: r.day_of_week,
  openTime: formatTimeForJson(r.open_time),
  closeTime: formatTimeForJson(r.close_time),
  closed: Boolean(r.closed),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatSettings = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  cancellationWindowHours: r.cancellation_window_hours,
  maxAdvanceBookingDays: r.max_advance_booking_days,
  advanceDepositPct: r.advance_deposit_pct != null ? Number(r.advance_deposit_pct) : null,
  minSlotMinutes: r.min_slot_minutes,
  maxSlotMinutes: r.max_slot_minutes,
  autoConfirmBookings: r.auto_confirm_bookings,
  allowWalkInBookings: r.allow_walk_in_bookings,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatPolicy = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  policyType: r.policy_type,
  policyText: r.policy_text,
  active: r.active,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatLegalEntity = (r) => ({
  id: r.id,
  venueId: r.venue_id,
  legalName: r.legal_name,
  gstin: r.gstin,
  pan: r.pan,
  registrationNumber: r.registration_number,
  address: r.address,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const formatBankAccount = (r) => {
  const { last4 } = parseAccountPayload(r.account_number_encrypted);
  return {
    id: r.id,
    venueId: r.venue_id,
    accountName: r.account_name,
    accountNumberLast4: last4,
    ifsc: r.ifsc,
    bankName: r.bank_name,
    verificationStatus: r.verification_status,
    isPrimary: Boolean(r.is_primary),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
};

const assertNoOtherPrimary = async (venueId, excludeId = null) => {
  const rows = await venueDb`
    SELECT id FROM venue_bank_accounts
    WHERE venue_id = ${venueId} AND is_primary IS TRUE
    ${excludeId ? venueDb`AND id <> ${excludeId}` : venueDb``}
    LIMIT 1;
  `;
  if (rows[0]) {
    throw Object.assign(
      new Error("Another primary bank account already exists for this venue"),
      { status: 409 }
    );
  }
};

// ── Hours ────────────────────────────────────────────────────

export const getHours = async (venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_hours
    WHERE venue_id = ${venueId}
    ORDER BY day_of_week ASC;
  `;
  return rows.map(formatHour);
};

export const putHours = async (venueId, access, { days } = {}) => {
  if (!Array.isArray(days) || days.length === 0) {
    throw Object.assign(new Error("days array is required"), { status: 400 });
  }

  const upsertQueries = [];

  for (const day of days) {
    const dayOfWeek = Number(day.dayOfWeek);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw Object.assign(new Error("dayOfWeek must be an integer 0–6"), { status: 400 });
    }

    const closed = Boolean(day.closed);
    let openTime = null;
    let closeTime = null;

    if (closed) {
      openTime = day.openTime != null ? normalizeTime(day.openTime) : null;
      closeTime = day.closeTime != null ? normalizeTime(day.closeTime) : null;
    } else {
      if (day.openTime == null || day.closeTime == null) {
        throw Object.assign(
          new Error(`openTime and closeTime are required when day ${dayOfWeek} is not closed`),
          { status: 400 }
        );
      }
      openTime = normalizeTime(day.openTime);
      closeTime = normalizeTime(day.closeTime);
      if (timeToMinutes(openTime) >= timeToMinutes(closeTime)) {
        throw Object.assign(
          new Error(`openTime must be before closeTime for day ${dayOfWeek}`),
          { status: 400 }
        );
      }
    }

    upsertQueries.push(
      venueDb`
        INSERT INTO venue_hours (
          venue_id, day_of_week, open_time, close_time, closed, created_at, updated_at
        )
        VALUES (
          ${venueId}, ${dayOfWeek},
          ${openTime}::time, ${closeTime}::time, ${closed},
          NOW(), NOW()
        )
        ON CONFLICT ON CONSTRAINT venue_hours_venue_id_day_of_week_key
        DO UPDATE SET
          open_time = EXCLUDED.open_time,
          close_time = EXCLUDED.close_time,
          closed = EXCLUDED.closed,
          updated_at = NOW()
        RETURNING *;
      `
    );
  }

  if (typeof venueDb.transaction === "function") {
    await venueDb.transaction(upsertQueries);
  } else {
    for (const q of upsertQueries) {
      await q;
    }
  }

  const hours = await getHours(venueId);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_hours.updated",
      targetType: "venue_hours",
      targetId: String(venueId),
      metadata: { dayCount: days.length },
    });
  }

  return hours;
};

// ── Settings ─────────────────────────────────────────────────

export const getSettings = async (venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_settings WHERE venue_id = ${venueId} LIMIT 1;
  `;
  return rows[0] ? formatSettings(rows[0]) : null;
};

export const patchSettings = async (venueId, access, patch = {}) => {
  const {
    cancellationWindowHours,
    maxAdvanceBookingDays,
    advanceDepositPct,
    minSlotMinutes,
    maxSlotMinutes,
    autoConfirmBookings,
    allowWalkInBookings,
  } = patch;

  const rows = await venueDb`
    INSERT INTO venue_settings (
      venue_id,
      cancellation_window_hours,
      max_advance_booking_days,
      advance_deposit_pct,
      min_slot_minutes,
      max_slot_minutes,
      auto_confirm_bookings,
      allow_walk_in_bookings,
      created_at,
      updated_at
    )
    VALUES (
      ${venueId},
      ${cancellationWindowHours ?? null},
      ${maxAdvanceBookingDays ?? null},
      ${advanceDepositPct != null ? Number(advanceDepositPct) : null},
      ${minSlotMinutes ?? null},
      ${maxSlotMinutes ?? null},
      ${autoConfirmBookings ?? null},
      ${allowWalkInBookings ?? null},
      NOW(),
      NOW()
    )
    ON CONFLICT (venue_id) DO UPDATE SET
      cancellation_window_hours = COALESCE(
        ${cancellationWindowHours !== undefined ? cancellationWindowHours : null},
        venue_settings.cancellation_window_hours
      ),
      max_advance_booking_days = COALESCE(
        ${maxAdvanceBookingDays !== undefined ? maxAdvanceBookingDays : null},
        venue_settings.max_advance_booking_days
      ),
      advance_deposit_pct = COALESCE(
        ${advanceDepositPct !== undefined ? Number(advanceDepositPct) : null},
        venue_settings.advance_deposit_pct
      ),
      min_slot_minutes = COALESCE(
        ${minSlotMinutes !== undefined ? minSlotMinutes : null},
        venue_settings.min_slot_minutes
      ),
      max_slot_minutes = COALESCE(
        ${maxSlotMinutes !== undefined ? maxSlotMinutes : null},
        venue_settings.max_slot_minutes
      ),
      auto_confirm_bookings = COALESCE(
        ${autoConfirmBookings !== undefined ? autoConfirmBookings : null},
        venue_settings.auto_confirm_bookings
      ),
      allow_walk_in_bookings = COALESCE(
        ${allowWalkInBookings !== undefined ? allowWalkInBookings : null},
        venue_settings.allow_walk_in_bookings
      ),
      updated_at = NOW()
    RETURNING *;
  `;

  const settings = formatSettings(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_settings.updated",
      targetType: "venue_settings",
      targetId: settings.id,
    });
  }

  return settings;
};

// ── Policies ─────────────────────────────────────────────────

export const listPolicies = async (venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_policies
    WHERE venue_id = ${venueId}
    ORDER BY created_at DESC NULLS LAST;
  `;
  return rows.map(formatPolicy);
};

export const createPolicy = async (venueId, access, { policyType, policyText, active = true } = {}) => {
  if (!policyType?.trim()) {
    throw Object.assign(new Error("policyType is required"), { status: 400 });
  }
  if (!policyText?.trim()) {
    throw Object.assign(new Error("policyText is required"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO venue_policies (
      venue_id, policy_type, policy_text, active, created_at, updated_at
    )
    VALUES (
      ${venueId}, ${policyType.trim()}, ${policyText.trim()}, ${Boolean(active)},
      NOW(), NOW()
    )
    RETURNING *;
  `;
  const policy = formatPolicy(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_policy.created",
      targetType: "venue_policy",
      targetId: policy.id,
    });
  }

  return policy;
};

export const patchPolicy = async (policyId, venueId, { policyType, policyText, active } = {}) => {
  const existing = await venueDb`
    SELECT id FROM venue_policies
    WHERE id = ${policyId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Policy not found"), { status: 404 });
  }

  const rows = await venueDb`
    UPDATE venue_policies SET
      policy_type = COALESCE(${policyType != null ? policyType.trim() : null}, policy_type),
      policy_text = COALESCE(${policyText != null ? policyText.trim() : null}, policy_text),
      active = COALESCE(${active !== undefined ? active : null}, active),
      updated_at = NOW()
    WHERE id = ${policyId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatPolicy(rows[0]);
};

// ── Legal entities ───────────────────────────────────────────

export const listLegalEntities = async (venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_legal_entities
    WHERE venue_id = ${venueId}
    ORDER BY created_at DESC NULLS LAST;
  `;
  return rows.map(formatLegalEntity);
};

export const getLegalEntity = async (entityId, venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_legal_entities
    WHERE id = ${entityId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) return null;
  return formatLegalEntity(rows[0]);
};

export const createLegalEntity = async (venueId, access, body = {}) => {
  const { legalName, gstin, pan, registrationNumber, address } = body;
  if (!legalName?.trim()) {
    throw Object.assign(new Error("legalName is required"), { status: 400 });
  }

  const rows = await venueDb`
    INSERT INTO venue_legal_entities (
      venue_id, legal_name, gstin, pan, registration_number, address,
      created_at, updated_at
    )
    VALUES (
      ${venueId}, ${legalName.trim()},
      ${gstin ?? null}, ${pan ?? null}, ${registrationNumber ?? null}, ${address ?? null},
      NOW(), NOW()
    )
    RETURNING *;
  `;
  const entity = formatLegalEntity(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_legal_entity.created",
      targetType: "venue_legal_entity",
      targetId: entity.id,
    });
  }

  return entity;
};

export const patchLegalEntity = async (entityId, venueId, body = {}) => {
  const existing = await getLegalEntity(entityId, venueId);
  if (!existing) {
    throw Object.assign(new Error("Legal entity not found"), { status: 404 });
  }

  const { legalName, gstin, pan, registrationNumber, address } = body;

  const rows = await venueDb`
    UPDATE venue_legal_entities SET
      legal_name = COALESCE(${legalName != null ? legalName.trim() : null}, legal_name),
      gstin = COALESCE(${gstin !== undefined ? gstin : null}, gstin),
      pan = COALESCE(${pan !== undefined ? pan : null}, pan),
      registration_number = COALESCE(
        ${registrationNumber !== undefined ? registrationNumber : null},
        registration_number
      ),
      address = COALESCE(${address !== undefined ? address : null}, address),
      updated_at = NOW()
    WHERE id = ${entityId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  return formatLegalEntity(rows[0]);
};

// ── Bank accounts ────────────────────────────────────────────

export const listBankAccounts = async (venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_bank_accounts
    WHERE venue_id = ${venueId}
    ORDER BY is_primary DESC NULLS LAST, created_at DESC NULLS LAST;
  `;
  return rows.map(formatBankAccount);
};

export const getBankAccount = async (accountId, venueId) => {
  const rows = await venueDb`
    SELECT * FROM venue_bank_accounts
    WHERE id = ${accountId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!rows[0]) return null;
  return formatBankAccount(rows[0]);
};

export const createBankAccount = async (venueId, access, body = {}) => {
  const {
    accountName,
    accountNumber,
    ifsc,
    bankName,
    verificationStatus = "pending",
    isPrimary = false,
    replacePrimary = false,
  } = body;

  if (!accountName?.trim()) {
    throw Object.assign(new Error("accountName is required"), { status: 400 });
  }
  if (!ifsc?.trim()) {
    throw Object.assign(new Error("ifsc is required"), { status: 400 });
  }

  if (isPrimary) {
    if (replacePrimary) {
      await venueDb`
        UPDATE venue_bank_accounts
        SET is_primary = false, updated_at = NOW()
        WHERE venue_id = ${venueId} AND is_primary IS TRUE;
      `;
    } else {
      await assertNoOtherPrimary(venueId);
    }
  }

  const accountNumberEncrypted = encryptAccountNumber(accountNumber);

  const rows = await venueDb`
    INSERT INTO venue_bank_accounts (
      venue_id, account_name, account_number_encrypted, ifsc, bank_name,
      verification_status, is_primary, created_at, updated_at
    )
    VALUES (
      ${venueId}, ${accountName.trim()}, ${accountNumberEncrypted}, ${ifsc.trim()},
      ${bankName ?? null}, ${verificationStatus}, ${Boolean(isPrimary)},
      NOW(), NOW()
    )
    RETURNING *;
  `;
  const account = formatBankAccount(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_bank_account.created",
      targetType: "venue_bank_account",
      targetId: account.id,
      metadata: { isPrimary: account.isPrimary },
    });
  }

  return account;
};

export const patchBankAccount = async (accountId, venueId, access, body = {}) => {
  const existing = await venueDb`
    SELECT * FROM venue_bank_accounts
    WHERE id = ${accountId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Bank account not found"), { status: 404 });
  }

  const {
    accountName,
    accountNumber,
    ifsc,
    bankName,
    verificationStatus,
    isPrimary,
    replacePrimary = false,
  } = body;

  if (isPrimary === true) {
    if (replacePrimary) {
      await venueDb`
        UPDATE venue_bank_accounts
        SET is_primary = false, updated_at = NOW()
        WHERE venue_id = ${venueId} AND is_primary IS TRUE AND id <> ${accountId};
      `;
    } else {
      await assertNoOtherPrimary(venueId, accountId);
    }
  }

  let accountNumberEncrypted;
  if (accountNumber !== undefined) {
    accountNumberEncrypted = encryptAccountNumber(accountNumber);
  }

  const rows = await venueDb`
    UPDATE venue_bank_accounts SET
      account_name = COALESCE(${accountName != null ? accountName.trim() : null}, account_name),
      account_number_encrypted = COALESCE(
        ${accountNumberEncrypted !== undefined ? accountNumberEncrypted : null},
        account_number_encrypted
      ),
      ifsc = COALESCE(${ifsc != null ? ifsc.trim() : null}, ifsc),
      bank_name = COALESCE(${bankName !== undefined ? bankName : null}, bank_name),
      verification_status = COALESCE(
        ${verificationStatus !== undefined ? verificationStatus : null},
        verification_status
      ),
      is_primary = COALESCE(${isPrimary !== undefined ? isPrimary : null}, is_primary),
      updated_at = NOW()
    WHERE id = ${accountId} AND venue_id = ${venueId}
    RETURNING *;
  `;
  const account = formatBankAccount(rows[0]);

  if (access && (accountNumber !== undefined || isPrimary !== undefined)) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_bank_account.updated",
      targetType: "venue_bank_account",
      targetId: account.id,
    });
  }

  return account;
};

export const setPrimaryBankAccount = async (accountId, venueId, access) => {
  const existing = await venueDb`
    SELECT id FROM venue_bank_accounts
    WHERE id = ${accountId} AND venue_id = ${venueId}
    LIMIT 1;
  `;
  if (!existing[0]) {
    throw Object.assign(new Error("Bank account not found"), { status: 404 });
  }

  // Atomically demote any existing primary and promote target
  await venueDb`
    UPDATE venue_bank_accounts
    SET is_primary = false, updated_at = NOW()
    WHERE venue_id = ${venueId} AND is_primary IS TRUE AND id <> ${accountId};
  `;

  const rows = await venueDb`
    UPDATE venue_bank_accounts
    SET is_primary = true, updated_at = NOW()
    WHERE id = ${accountId} AND venue_id = ${venueId}
    RETURNING *;
  `;

  const account = formatBankAccount(rows[0]);

  if (access) {
    await writeAuditEvent({
      staffAccountId: access.staffAccountId,
      organisationId: access.organisationId,
      venueId,
      action: "venue_bank_account.set_primary",
      targetType: "venue_bank_account",
      targetId: account.id,
      metadata: { isPrimary: true },
    });
  }

  return account;
};


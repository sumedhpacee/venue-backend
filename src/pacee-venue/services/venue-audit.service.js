import { venueDb } from "../../config/db-venue.js";

const SENSITIVE_KEY_PATTERN = /^(password|token|raw_?token|invite_?token|secret|api_?key|api_?secret|authorization|credential|private_?key)$/i;

export const sanitizeAuditMetadata = (val, depth = 0) => {
  if (val == null || depth > 6) return val;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeAuditMetadata(item, depth + 1));
  }
  if (typeof val === "object") {
    const clean = {};
    for (const [key, value] of Object.entries(val)) {
      if (SENSITIVE_KEY_PATTERN.test(key.replace(/[^a-zA-Z0-9_]/g, ""))) {
        clean[key] = "[REDACTED]";
      } else if (typeof value === "object" && value !== null) {
        clean[key] = sanitizeAuditMetadata(value, depth + 1);
      } else {
        clean[key] = value;
      }
    }
    return clean;
  }
  return val;
};

export const writeAuditEvent = async ({
  staffAccountId,
  organisationId,
  venueId = null,
  action,
  targetType = null,
  targetId = null,
  metadata = null,
}) => {
  if (!staffAccountId || !organisationId || !action) return;
  try {
    const safeMetadata = metadata ? sanitizeAuditMetadata(metadata) : null;
    await venueDb`
      INSERT INTO audit_events (
        staff_account_id, organisation_id, venue_id,
        action, target_type, target_id, metadata, created_at
      )
      VALUES (
        ${staffAccountId},
        ${organisationId},
        ${venueId},
        ${action},
        ${targetType},
        ${targetId != null ? String(targetId) : null},
        ${safeMetadata ? JSON.stringify(safeMetadata) : null}::jsonb,
        NOW()
      );
    `;
    console.log(
      `[Neon DB][Audit Log] Stored: "${action}" (venue: ${venueId || "org"}, target: ${targetType || "none"} #${targetId || "N/A"})`
    );
  } catch (err) {
    console.warn("audit_events write failed:", err.message);
  }
};

const formatAuditEvent = (r) => ({
  id: r.id,
  staffAccountId: r.staff_account_id,
  organisationId: r.organisation_id,
  venueId: r.venue_id,
  action: r.action,
  targetType: r.target_type,
  targetId: r.target_id,
  metadata: r.metadata ?? null,
  ipAddress: r.ip_address ?? null,
  createdAt: r.created_at,
});

export const listAuditEvents = async ({
  organisationId,
  venueId,
  limit = 50,
  offset = 0,
  action,
  staffAccountId,
  targetType,
  from,
  to,
} = {}) => {
  const rows = await venueDb`
    SELECT *
    FROM audit_events
    WHERE organisation_id = ${organisationId}
      AND (venue_id IS NULL OR venue_id = ${venueId})
      ${action ? venueDb`AND action = ${action}` : venueDb``}
      ${staffAccountId ? venueDb`AND staff_account_id = ${staffAccountId}` : venueDb``}
      ${targetType ? venueDb`AND target_type = ${targetType}` : venueDb``}
      ${from ? venueDb`AND created_at >= ${from}::timestamptz` : venueDb``}
      ${to ? venueDb`AND created_at <= ${to}::timestamptz` : venueDb``}
    ORDER BY created_at DESC NULLS LAST
    LIMIT ${limit} OFFSET ${offset};
  `;
  return rows.map(formatAuditEvent);
};

export const getAuditEvent = async (id, organisationId, venueId) => {
  const rows = await venueDb`
    SELECT *
    FROM audit_events
    WHERE id = ${id}
      AND organisation_id = ${organisationId}
      AND (venue_id IS NULL OR venue_id = ${venueId})
    LIMIT 1;
  `;
  return rows[0] ? formatAuditEvent(rows[0]) : null;
};

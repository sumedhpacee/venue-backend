import { sql } from "../config/db.js";

/**
 * Minimal report foundation (Phase P11.8) — see migration
 * 036_user_reports.sql's own header for what this deliberately is NOT
 * (a moderation/admin/appeal system). Reporting never blocks the
 * reported user — those are two separate, explicit actions.
 */

const REASONS = ["harassment", "spam", "inappropriate_behavior", "impersonation", "scam", "other"];
const CONTEXT_TYPES = ["profile", "play_call", "chat"];

const userExists = async (userId) => {
  const rows = await sql`SELECT 1 FROM users WHERE id = ${userId} LIMIT 1`;
  return rows.length > 0;
};

const formatReport = (row) => ({
  id: row.id,
  reportedUserId: row.reported_user_id,
  reason: row.reason,
  status: row.status,
  createdAt: row.created_at,
});

/**
 * File a report. Validation, in order:
 *   - reporter != reported user
 *   - reported user exists
 *   - reason is one of the fixed set
 *   - details, if present, is a string within the length the DB also enforces
 *   - contextType, if present, is one of the fixed set (contextId is opaque,
 *     never dereferenced/joined against another table — see file header)
 * Duplicate-open protection is enforced by the DB's own partial unique
 * index (idx_user_reports_no_duplicate_open) — a 23505 here means the
 * same reporter already has an OPEN report against this user for this
 * exact context, translated to a clear, specific error rather than a raw
 * constraint violation.
 */
export const createReport = async (
  reporterId,
  { reportedUserId, reason, details = null, contextType = null, contextId = null },
) => {
  if (reporterId === reportedUserId) throw new Error("SELF_REPORT");
  if (!REASONS.includes(reason)) throw new Error("INVALID_REASON");
  if (details != null && (typeof details !== "string" || details.length > 1000)) {
    throw new Error("INVALID_DETAILS");
  }
  if (contextType != null && !CONTEXT_TYPES.includes(contextType))
    throw new Error("INVALID_CONTEXT_TYPE");
  if (!(await userExists(reportedUserId))) throw new Error("USER_NOT_FOUND");

  const trimmedDetails = details?.trim() || null;

  try {
    const rows = await sql`
      INSERT INTO user_reports (reporter_id, reported_user_id, reason, details, context_type, context_id)
      VALUES (${reporterId}, ${reportedUserId}, ${reason}, ${trimmedDetails}, ${contextType}, ${contextId})
      RETURNING *
    `;
    return formatReport(rows[0]);
  } catch (err) {
    if (err.code === "23505") throw new Error("REPORT_ALREADY_OPEN", { cause: err });
    throw err;
  }
};

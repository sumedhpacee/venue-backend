import { createReport as createReportService } from "../services/reports.service.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

const KNOWN_ERROR = {
  SELF_REPORT: [400, "You cannot report yourself"],
  INVALID_REASON: [
    400,
    "reason must be one of: harassment, spam, inappropriate_behavior, impersonation, scam, other",
  ],
  INVALID_DETAILS: [400, "details must be 1000 characters or fewer"],
  INVALID_CONTEXT_TYPE: [400, "contextType must be one of: profile, play_call, chat"],
  USER_NOT_FOUND: [404, "User not found"],
  REPORT_ALREADY_OPEN: [409, "You already have an open report for this"],
};

/** POST /reports — Body: { reportedUserId, reason, details?, contextType?, contextId? } */
export const createReport = async (req, res) => {
  const { reportedUserId, reason, details, contextType, contextId } = req.body;

  if (!reportedUserId || typeof reportedUserId !== "string") {
    return res.status(400).json({ error: "reportedUserId is required" });
  }
  if (!reason || typeof reason !== "string") {
    return res.status(400).json({ error: "reason is required" });
  }

  try {
    const report = await createReportService(req.userId, {
      reportedUserId,
      reason,
      details: details ?? null,
      contextType: contextType ?? null,
      contextId: contextId ?? null,
    });
    return res.status(201).json({ report });
  } catch (err) {
    const mapped = KNOWN_ERROR[err.message];
    if (mapped) return res.status(mapped[0]).json({ error: mapped[1] });
    return sendUnexpectedError(res, "Create report error", err, "Failed to submit report");
  }
};

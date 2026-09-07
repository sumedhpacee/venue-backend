import {
  createMergeRequest,
  getMergeRequestsForMatch,
  respondToMergeRequest,
} from "../services/matchMerge.service.js";
import { notifyUser } from "../utils/notify.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

const ERROR_MAP = {
  MATCH_NOT_FOUND:         { status: 404, message: "Match not found" },
  CANNOT_MERGE_OWN_MATCH:  { status: 400, message: "You cannot merge into your own match" },
  MATCH_NOT_OPEN:          { status: 400, message: "Match is not open" },
  GROUP_ALREADY_LINKED:    { status: 400, message: "This group is already linked to the match" },
  NOT_GROUP_ADMIN:         { status: 403, message: "Only a group admin can request a merge" },
  GROUP_NOT_FOUND:         { status: 404, message: "Group not found" },
  NOT_ENOUGH_SLOTS:        { status: 400, message: "Not enough open slots for your group" },
  ALREADY_MERGED:          { status: 409, message: "This group has already been merged" },
  MERGE_REQUEST_PENDING:   { status: 409, message: "A merge request is already pending" },
  REQUEST_NOT_FOUND:       { status: 404, message: "Merge request not found" },
  NOT_MATCH_CREATOR:       { status: 403, message: "Only the match creator can respond" },
  REQUEST_ALREADY_HANDLED: { status: 400, message: "This request has already been handled" },
  INVALID_ACTION:          { status: 400, message: "action must be accept or decline" },
};

const handle = (res, err, label) => {
  const mapped = ERROR_MAP[err.message];
  if (mapped) return res.status(mapped.status).json({ error: mapped.message });
  return sendUnexpectedError(res, label, err);
};

/**
 * POST /matches/:matchId/merge-requests
 * Body: { groupId, message? }
 */
export const requestMerge = async (req, res) => {
  const { matchId } = req.params;
  const { groupId, message } = req.body;

  if (!groupId) return res.status(400).json({ error: "groupId is required" });

  try {
    const result = await createMergeRequest(matchId, req.userId, groupId, message);

    // Notify the match creator
    await notifyUser(result.matchCreatorId, {
      type: "merge_request",
      title: "Group merge request",
      message: `${result.requesterName ?? "Someone"} wants to merge their group "${result.groupName}" (${result.groupMemberCount} members) into your match.`,
      referenceId: result.id,
      referenceType: "merge_request",
      actorId: req.userId,
    });

    return res.status(201).json({ mergeRequest: result });
  } catch (err) {
    return handle(res, err, "requestMerge");
  }
};

/**
 * GET /matches/:matchId/merge-requests
 * Returns all merge requests for the match (visible to all participants, actionable by creator only).
 */
export const listMergeRequests = async (req, res) => {
  const { matchId } = req.params;
  try {
    const requests = await getMergeRequestsForMatch(matchId, req.userId);
    return res.json({ mergeRequests: requests });
  } catch (err) {
    return handle(res, err, "listMergeRequests");
  }
};

/**
 * PATCH /matches/:matchId/merge-requests/:requestId
 * Body: { action: "accept" | "decline" }
 */
export const respondMerge = async (req, res) => {
  const { requestId } = req.params;
  const { action } = req.body;

  if (!action) return res.status(400).json({ error: "action is required" });

  try {
    const result = await respondToMergeRequest(requestId, req.userId, action);

    // Notify the requester
    const notifType = action === "accept" ? "merge_accepted" : "merge_declined";
    const notifTitle = action === "accept" ? "Merge request accepted!" : "Merge request declined";
    const notifMessage = action === "accept"
      ? `Your group "${result.groupName}" can now join "${result.matchTitle}". Members can find it in the feed.`
      : `Your merge request for "${result.matchTitle}" was declined.`;

    await notifyUser(result.requesterId, {
      type: notifType,
      title: notifTitle,
      message: notifMessage,
      referenceId: result.matchId,
      referenceType: "match",
      actorId: req.userId,
    });

    return res.json({ mergeRequest: result });
  } catch (err) {
    return handle(res, err, "respondMerge");
  }
};

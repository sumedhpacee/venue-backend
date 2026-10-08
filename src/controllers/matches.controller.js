import {
  createMatch as createMatchService,
  getMatchById as getMatchByIdService,
  getMatchesFeed as getMatchesFeedService,
  getMyCreatedMatches as getMyCreatedMatchesService,
  getMyJoinedMatches as getMyJoinedMatchesService,
  updateMatch as updateMatchService,
  cancelMatch as cancelMatchService,
  createJoinRequest as createJoinRequestService,
  respondToJoinRequest as respondToJoinRequestService,
  getJoinRequestsForMatch as getJoinRequestsForMatchService,
  getMyJoinRequests as getMyJoinRequestsService,
  getAllIncomingJoinRequests as getAllIncomingJoinRequestsService,
  dismissMatch as dismissMatchService,
  getMatchAttendance as getMatchAttendanceService,
  recordMatchAttendance as recordMatchAttendanceService,
  getMatchMvp as getMatchMvpService,
  setMatchMvp as setMatchMvpService,
} from "../services/matches.service.js";
import { notifyUser } from "../utils/notify.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

/**
 * POST /matches
 * Create a new match.
 */
export const createMatch = async (req, res) => {
  const {
    sportName,
    title,
    matchType,
    matchDate,
    startTime,
    endTime,
    timeFlexible,
    maxPlayers,
    skillLevel,
    depositAmount,
    visibility,
    locationText,
    latitude,
    longitude,
    groupId,
  } = req.body;

  if (!sportName) return res.status(400).json({ error: "sportName is required" });
  if (!matchDate) return res.status(400).json({ error: "matchDate is required" });
  if (!timeFlexible && !startTime)
    return res.status(400).json({ error: "startTime is required when time is not flexible" });
  if (!maxPlayers || maxPlayers < 1) {
    return res.status(400).json({ error: "maxPlayers must be at least 1" });
  }

  const validMatchTypes = ["casual", "competitive", "practice"];
  if (matchType && !validMatchTypes.includes(matchType)) {
    return res
      .status(400)
      .json({ error: `matchType must be one of: ${validMatchTypes.join(", ")}` });
  }

  const validSkillLevels = ["beginner", "intermediate", "advanced"];
  if (skillLevel && !validSkillLevels.includes(skillLevel)) {
    return res
      .status(400)
      .json({ error: `skillLevel must be one of: ${validSkillLevels.join(", ")}` });
  }

  const validVisibilities = ["public", "group_only", "private"];
  if (visibility && !validVisibilities.includes(visibility)) {
    return res
      .status(400)
      .json({ error: `visibility must be one of: ${validVisibilities.join(", ")}` });
  }

  try {
    const match = await createMatchService({
      creatorId: req.userId,
      sportName,
      title: title || null,
      matchType,
      matchDate,
      startTime: startTime || null,
      endTime: endTime || null,
      timeFlexible: !!timeFlexible,
      maxPlayers,
      skillLevel,
      depositAmount,
      visibility,
      locationText,
      latitude,
      longitude,
      groupId: groupId || null,
    });

    return res.status(201).json({ match });
  } catch (err) {
    console.error("Create match error:", err);
    if (err.message === "SPORT_NOT_FOUND") {
      return res.status(400).json({ error: "Invalid sport name" });
    }
    if (err.message === "GROUP_NOT_FOUND" || err.code === "23503") {
      return res.status(400).json({ error: "Invalid group ID — group does not exist" });
    }
    if (err.message === "GROUP_TOO_LARGE") {
      return res.status(400).json({ error: "Group has more members than the max players allowed" });
    }
    if (err.message === "INVALID_TIME_FORMAT") {
      return res.status(400).json({ error: "startTime/endTime must be valid times" });
    }
    if (err.message === "END_NOT_AFTER_START") {
      return res.status(400).json({ error: "endTime must be after startTime" });
    }
    if (err.message === "DURATION_TOO_SHORT") {
      return res.status(400).json({
        error: `Match duration must be at least ${err.minDuration} minutes for ${err.sportName}.`,
      });
    }
    // Not routed through sendUnexpectedError: this catch already logs
    // unconditionally above (for the known-error branches too), so calling
    // the helper here would double-log. Just drop the err.message leak.
    return res.status(500).json({ error: "Failed to create match" });
  }
};

/**
 * GET /matches/feed
 * Get matches for the user's home feed (swipe discovery).
 */
export const getMatchesFeed = async (req, res) => {
  const { sport, skill_level, match_type, visibility, page = 1, limit = 10 } = req.query;

  try {
    const result = await getMatchesFeedService(req.userId, {
      sport: sport || null,
      skillLevel: skill_level || null,
      matchType: match_type || null,
      visibility: visibility || null,
      page: Math.max(1, parseInt(page, 10) || 1),
      limit: Math.min(50, Math.max(1, parseInt(limit, 10) || 10)),
    });

    return res.json(result);
  } catch (err) {
    return sendUnexpectedError(res, "Get matches feed error", err, "Failed to fetch matches feed");
  }
};

/**
 * GET /matches/:matchId
 * Get single match details.
 */
export const getMatchById = async (req, res) => {
  const { matchId } = req.params;

  try {
    const match = await getMatchByIdService(matchId, req.userId);
    if (!match) return res.status(404).json({ error: "Match not found" });
    return res.json({ match });
  } catch (err) {
    return sendUnexpectedError(res, "Get match error", err, "Failed to fetch match");
  }
};

/**
 * GET /matches/my/created
 * Get all matches created by the authenticated user.
 */
export const getMyCreatedMatches = async (req, res) => {
  try {
    const matches = await getMyCreatedMatchesService(req.userId);
    return res.json({ matches });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get my created matches error",
      err,
      "Failed to fetch created matches",
    );
  }
};

/**
 * GET /matches/my/joined
 * Get all matches the user has been accepted into.
 */
export const getMyJoinedMatches = async (req, res) => {
  try {
    const matches = await getMyJoinedMatchesService(req.userId);
    return res.json({ matches });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get my joined matches error",
      err,
      "Failed to fetch joined matches",
    );
  }
};

/**
 * PATCH /matches/:matchId
 * Update a match (creator-only, partial fields).
 */
export const updateMatch = async (req, res) => {
  const { matchId } = req.params;

  try {
    const match = await updateMatchService(matchId, req.userId, req.body);
    if (!match) {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    return res.json({ match });
  } catch (err) {
    if (err.message === "INVALID_TIME_FORMAT") {
      return res.status(400).json({ error: "startTime/endTime must be valid times" });
    }
    if (err.message === "END_NOT_AFTER_START") {
      return res.status(400).json({ error: "endTime must be after startTime" });
    }
    if (err.message === "DURATION_TOO_SHORT") {
      return res.status(400).json({
        error: `Match duration must be at least ${err.minDuration} minutes for ${err.sportName}.`,
      });
    }
    return sendUnexpectedError(res, "Update match error", err, "Failed to update match");
  }
};

/**
 * POST /matches/:matchId/cancel
 * Cancel a match (creator-only).
 */
export const cancelMatch = async (req, res) => {
  const { matchId } = req.params;

  try {
    const result = await cancelMatchService(matchId, req.userId);

    if (result.error === "NOT_FOUND") {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    if (result.error === "ALREADY_CANCELLED") {
      return res.status(400).json({ error: "Match is already cancelled" });
    }

    // Notify all accepted players about cancellation
    if (result.acceptedPlayerIds) {
      for (const playerId of result.acceptedPlayerIds) {
        await notifyUser(playerId, {
          type: "match_cancelled",
          title: "Match cancelled",
          message: `A match you joined has been cancelled by the organizer.`,
          referenceId: matchId,
          referenceType: "match",
          actorId: req.userId,
        });
      }
    }

    return res.json({ message: "Match cancelled successfully" });
  } catch (err) {
    return sendUnexpectedError(res, "Cancel match error", err, "Failed to cancel match");
  }
};

/**
 * POST /matches/:matchId/join
 * Request to join a match (swipe right).
 */
export const requestToJoin = async (req, res) => {
  const { matchId } = req.params;

  try {
    const result = await createJoinRequestService(matchId, req.userId);

    // Send persistent notification to match creator
    await notifyUser(result.matchCreatorId, {
      type: "match_join_request",
      title: "Join request for your match",
      message: `Someone wants to join your ${result.sportName || ""} match "${result.matchTitle}".`,
      actionStatus: "pending",
      referenceId: result.joinRequest.id,
      referenceType: "join_request",
      actorId: req.userId,
    });

    return res.status(201).json({ joinRequest: result.joinRequest });
  } catch (err) {
    console.error("Request to join error:", err);

    const errorMap = {
      MATCH_NOT_FOUND: { status: 404, message: "Match not found" },
      CANNOT_JOIN_OWN_MATCH: { status: 400, message: "You cannot join your own match" },
      MATCH_NOT_OPEN: { status: 400, message: "Match is not open for joining" },
      MATCH_FULL: { status: 400, message: "Match is already full" },
      ALREADY_REQUESTED: { status: 409, message: "You have already requested to join this match" },
    };

    const mapped = errorMap[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });

    return res.status(500).json({ error: "Failed to send join request" });
  }
};

/**
 * PATCH /matches/join-requests/:requestId
 * Accept or reject a join request (creator-only).
 * Body: { action: "accept" | "reject" }
 */
export const respondToJoinRequest = async (req, res) => {
  const { requestId } = req.params;
  const { action } = req.body;

  if (!action || !["accept", "reject"].includes(action)) {
    return res.status(400).json({ error: "action must be 'accept' or 'reject'" });
  }

  try {
    const result = await respondToJoinRequestService(requestId, req.userId, action);

    // Notify the requester about the response
    const notifType = action === "accept" ? "match_request_accepted" : "match_request_rejected";
    const notifTitle = action === "accept" ? "Join request accepted!" : "Join request declined";
    const notifMessage =
      action === "accept"
        ? `Your request to join "${result.matchTitle}" has been accepted. Get ready to play!`
        : `Your request to join "${result.matchTitle}" has been declined.`;

    await notifyUser(result.requesterId, {
      type: notifType,
      title: notifTitle,
      message: notifMessage,
      referenceId: result.matchId,
      referenceType: "match",
      actorId: req.userId,
    });

    // If match is now full, notify creator
    if (result.matchFull) {
      await notifyUser(result.creatorId, {
        type: "match_full",
        title: "Match is full!",
        message: `"${result.matchTitle}" has reached its player limit. All spots are filled.`,
        referenceId: result.matchId,
        referenceType: "match",
      });
    }

    return res.json({ joinRequest: result.joinRequest });
  } catch (err) {
    console.error("Respond to join request error:", err);

    const errorMap = {
      INVALID_ACTION: { status: 400, message: "action must be 'accept' or 'reject'" },
      REQUEST_NOT_FOUND: { status: 404, message: "Join request not found" },
      NOT_MATCH_CREATOR: { status: 403, message: "Only the match creator can respond to requests" },
      REQUEST_ALREADY_HANDLED: { status: 400, message: "This request has already been handled" },
      MATCH_FULL: { status: 400, message: "Match is already full" },
    };

    const mapped = errorMap[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });

    return res.status(500).json({ error: "Failed to respond to join request" });
  }
};

/**
 * GET /matches/:matchId/join-requests
 * Get all join requests for a match (creator-only).
 */
export const getJoinRequestsForMatch = async (req, res) => {
  const { matchId } = req.params;

  try {
    const requests = await getJoinRequestsForMatchService(matchId, req.userId);
    if (requests === null) {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    return res.json({ joinRequests: requests });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get join requests error",
      err,
      "Failed to fetch join requests",
    );
  }
};

/**
 * GET /matches/:matchId/attendance
 * Get the full attendance sheet for a match (creator-only) — every genuine
 * participant (creator + accepted joiners), with their current attendance
 * status or null if not yet marked.
 */
export const getMatchAttendance = async (req, res) => {
  const { matchId } = req.params;

  try {
    const attendance = await getMatchAttendanceService(matchId, req.userId);
    if (attendance === null) {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    return res.json({ attendance });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get match attendance error",
      err,
      "Failed to fetch attendance",
    );
  }
};

/**
 * POST /matches/:matchId/attendance
 * Record attendance for one or more genuine participants (creator-only).
 * Body: { attendance: [{ userId, status }] } — status is one of
 * 'attended' | 'no_show' | 'late_cancel'. Every entry is validated against
 * the match's real participants (creator + accepted joiners) before
 * anything is written; a single invalid entry rejects the whole request.
 */
export const recordMatchAttendance = async (req, res) => {
  const { matchId } = req.params;
  const { attendance } = req.body;

  if (!Array.isArray(attendance) || attendance.length === 0) {
    return res.status(400).json({ error: "attendance must be a non-empty array" });
  }

  try {
    const result = await recordMatchAttendanceService(matchId, req.userId, attendance);
    return res.json({ attendance: result });
  } catch (err) {
    if (err.message === "MATCH_NOT_FOUND_OR_NOT_CREATOR") {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    if (err.message === "EMPTY_ATTENDANCE") {
      return res.status(400).json({ error: "attendance must be a non-empty array" });
    }
    if (err.message === "INVALID_STATUS") {
      return res.status(400).json({
        error: `status must be one of: attended, no_show, late_cancel`,
      });
    }
    if (err.message === "INVALID_PARTICIPANT") {
      return res.status(400).json({
        error: "Every user in attendance must be the match creator or an accepted participant",
      });
    }
    return sendUnexpectedError(
      res,
      "Record match attendance error",
      err,
      "Failed to record attendance",
    );
  }
};

/**
 * GET /matches/:matchId/mvp
 * Current MVP for a match, or { mvp: null } if none has been awarded yet.
 * No creator restriction — visible to any authenticated user.
 */
export const getMatchMvp = async (req, res) => {
  const { matchId } = req.params;

  try {
    const mvp = await getMatchMvpService(matchId);
    return res.json({ mvp });
  } catch (err) {
    if (err.message === "MATCH_NOT_FOUND") {
      return res.status(404).json({ error: "Match not found" });
    }
    return sendUnexpectedError(res, "Get match MVP error", err, "Failed to fetch MVP");
  }
};

/**
 * PUT /matches/:matchId/mvp
 * Set or change a match's MVP (creator-only, upsert). Body: { userId }.
 * Every eligibility rule (past match, not cancelled, real participant, not
 * the creator, attendance status exactly 'attended') is enforced
 * server-side in the service — the client's own UI filtering of eligible
 * candidates is never trusted as the actual authorization.
 */
export const setMatchMvp = async (req, res) => {
  const { matchId } = req.params;
  const { userId } = req.body;

  if (!userId || typeof userId !== "string") {
    return res.status(400).json({ error: "userId is required" });
  }

  try {
    const mvp = await setMatchMvpService(matchId, req.userId, userId);
    return res.json({ mvp });
  } catch (err) {
    if (err.message === "MATCH_NOT_FOUND_OR_NOT_CREATOR") {
      return res.status(404).json({ error: "Match not found or you are not the creator" });
    }
    if (err.message === "MATCH_CANCELLED") {
      return res.status(400).json({ error: "MVP cannot be awarded for a cancelled match" });
    }
    if (err.message === "MATCH_NOT_PAST") {
      return res
        .status(400)
        .json({ error: "MVP can only be awarded after the match has taken place" });
    }
    if (err.message === "MVP_CANNOT_BE_CREATOR") {
      return res.status(400).json({ error: "The match creator cannot be awarded MVP" });
    }
    if (err.message === "MVP_NOT_PARTICIPANT") {
      return res.status(400).json({ error: "MVP must be a participant in this match" });
    }
    if (err.message === "MVP_NO_ATTENDANCE_RECORD") {
      return res
        .status(400)
        .json({ error: "This participant has no recorded attendance for this match" });
    }
    if (err.message === "MVP_NO_SHOW") {
      return res.status(400).json({ error: "A participant marked as no-show cannot be MVP" });
    }
    if (err.message === "MVP_LATE_CANCEL") {
      return res.status(400).json({ error: "A participant marked as late-cancel cannot be MVP" });
    }
    return sendUnexpectedError(res, "Set match MVP error", err, "Failed to set MVP");
  }
};

/**
 * GET /matches/my/join-requests
 * Get all join requests sent by the authenticated user.
 */
export const getMyJoinRequests = async (req, res) => {
  try {
    const requests = await getMyJoinRequestsService(req.userId);
    return res.json({ joinRequests: requests });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get my join requests error",
      err,
      "Failed to fetch your join requests",
    );
  }
};

/**
 * GET /matches/my/incoming-requests
 * Get all join requests received across all matches the user created.
 */
export const getAllIncomingJoinRequests = async (req, res) => {
  try {
    const requests = await getAllIncomingJoinRequestsService(req.userId);
    return res.json({ joinRequests: requests });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get all incoming join requests error",
      err,
      "Failed to fetch incoming requests",
    );
  }
};

/**
 * POST /matches/:matchId/dismiss
 * Dismiss a match from the user's feed (swipe left).
 */
export const dismissMatch = async (req, res) => {
  const { matchId } = req.params;

  try {
    await dismissMatchService(req.userId, matchId);
    return res.json({ message: "Match dismissed" });
  } catch (err) {
    console.error("Dismiss match error:", err);
    if (err.message === "MATCH_NOT_FOUND") {
      return res.status(404).json({ error: "Match not found" });
    }
    return res.status(500).json({ error: "Failed to dismiss match" });
  }
};

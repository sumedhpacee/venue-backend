import {
  setMatchFormat as setMatchFormatService,
  setMatchSides as setMatchSidesService,
  getMatchRatingStatus as getMatchRatingStatusService,
  submitMatchResult as submitMatchResultService,
  confirmMatchResult as confirmMatchResultService,
  disputeMatchResult as disputeMatchResultService,
  resolveMatchResultDispute as resolveMatchResultDisputeService,
  correctMatchResult as correctMatchResultService,
  getMyCompetitiveRatings as getMyCompetitiveRatingsService,
} from "../services/competitiveRating.service.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";
import { RATING_FORMATS } from "../utils/competitiveRating.js";

const KNOWN_ERROR_STATUS = {
  MATCH_NOT_FOUND: 404,
  MATCH_NOT_FOUND_OR_NOT_CREATOR: 404,
  NO_RESULT_TO_CORRECT: 404,
  NO_PENDING_RESULT: 404,
  DISPUTE_NOT_FOUND: 404,

  NOT_A_MATCH_PARTICIPANT: 403,
  NOT_A_SIDE_PLAYER: 403,
  ONLY_CREATOR_CAN_SUBMIT_RESULT: 403,

  ROSTER_ALREADY_FROZEN: 409,
  RESULT_ALREADY_SUBMITTED: 409,
  RESULT_DISPUTED: 409,
  DISPUTE_ALREADY_RESOLVED: 409,

  INVALID_FORMAT: 400,
  FORMAT_NOT_SET: 400,
  INVALID_SIDES: 400,
  INVALID_SIDE_SIZE: 400,
  DUPLICATE_PLAYER_ON_SIDE: 400,
  PLAYER_ON_BOTH_SIDES: 400,
  MATCH_NOT_COMPETITIVE: 400,
  SPORT_FORMAT_NOT_RATED_V1: 400,
  MATCH_CANCELLED: 400,
  MATCH_NOT_PAST: 400,
  SIDES_NOT_SET: 400,
  ACTUAL_PARTICIPATION_NOT_CONFIRMED: 400,
  INVALID_OUTCOME: 400,
  INVALID_DISPUTE_REASON: 400,
  RESULT_NOT_DISPUTABLE: 400,
  RESULT_NOT_PENDING: 400,
  RESULT_NOT_CONFIRMED_YET: 400,
  CORRECTION_REASON_REQUIRED: 400,
};

const KNOWN_ERROR_MESSAGE = {
  MATCH_NOT_FOUND: "Match not found",
  MATCH_NOT_FOUND_OR_NOT_CREATOR: "Match not found or you are not the creator",
  NO_RESULT_TO_CORRECT: "This match has no confirmed result to correct",
  NO_PENDING_RESULT: "This match has no pending result",
  DISPUTE_NOT_FOUND: "Dispute not found",

  NOT_A_MATCH_PARTICIPANT: "You are not a participant in this match",
  NOT_A_SIDE_PLAYER: "You are not a rostered player on either side of this match",
  ONLY_CREATOR_CAN_SUBMIT_RESULT: "Only the match creator can submit a result",

  ROSTER_ALREADY_FROZEN: "The roster is already frozen and can no longer be edited directly",
  RESULT_ALREADY_SUBMITTED: "A result has already been submitted for this match",
  RESULT_DISPUTED: "This result is under dispute and cannot be confirmed",
  DISPUTE_ALREADY_RESOLVED: "This dispute has already been resolved",

  INVALID_FORMAT: `format must be one of: ${RATING_FORMATS.join(", ")}`,
  FORMAT_NOT_SET: "Set the match format before assigning sides or submitting a result",
  INVALID_SIDES: "sideA and sideB must be arrays of user ids",
  INVALID_SIDE_SIZE: "Side sizes must exactly match the match's format",
  DUPLICATE_PLAYER_ON_SIDE: "A player cannot appear more than once on the same side",
  PLAYER_ON_BOTH_SIDES: "A player cannot be on both sides",
  MATCH_NOT_COMPETITIVE: "Only competitive matches can be rated",
  SPORT_FORMAT_NOT_RATED_V1: "This sport/format combination is not rated in Competitive Rating V1",
  MATCH_CANCELLED: "A cancelled match cannot be rated",
  MATCH_NOT_PAST: "A result can only be recorded after the match has taken place",
  SIDES_NOT_SET: "Both sides must be fully assigned before a result can be recorded",
  ACTUAL_PARTICIPATION_NOT_CONFIRMED:
    "Every rostered player's attendance must be confirmed as 'attended' before this match can be rated",
  INVALID_OUTCOME: "outcome must be one of: side_a_win, side_b_win, draw",
  INVALID_DISPUTE_REASON:
    "reason must be one of: did_not_play, wrong_team, wrong_result, wrong_result_details",
  RESULT_NOT_DISPUTABLE: "This result can no longer be disputed",
  RESULT_NOT_PENDING: "This result is not awaiting confirmation",
  RESULT_NOT_CONFIRMED_YET: "Only a confirmed (already-rated) result can be corrected",
  CORRECTION_REASON_REQUIRED: "A correction reason is required",
};

const handleKnownOrUnexpected = (res, err, context, fallback) => {
  if (KNOWN_ERROR_STATUS[err.message]) {
    return res
      .status(KNOWN_ERROR_STATUS[err.message])
      .json({ error: KNOWN_ERROR_MESSAGE[err.message] });
  }
  return sendUnexpectedError(res, context, err, fallback);
};

/** PUT /matches/:matchId/rating-format — Body: { format } */
export const setMatchFormat = async (req, res) => {
  const { matchId } = req.params;
  const { format } = req.body;
  if (!format || typeof format !== "string") {
    return res.status(400).json({ error: "format is required" });
  }
  try {
    const result = await setMatchFormatService(matchId, req.userId, format);
    return res.json(result);
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Set match format error",
      "Failed to set match format",
    );
  }
};

/** PUT /matches/:matchId/sides — Body: { sideA: [userId], sideB: [userId] } */
export const setMatchSides = async (req, res) => {
  const { matchId } = req.params;
  const { sideA, sideB } = req.body;
  if (!Array.isArray(sideA) || !Array.isArray(sideB)) {
    return res.status(400).json({ error: "sideA and sideB must be arrays of user ids" });
  }
  try {
    const result = await setMatchSidesService(matchId, req.userId, sideA, sideB);
    return res.json(result);
  } catch (err) {
    return handleKnownOrUnexpected(res, err, "Set match sides error", "Failed to set match sides");
  }
};

/** GET /matches/:matchId/rating-status */
export const getMatchRatingStatus = async (req, res) => {
  const { matchId } = req.params;
  try {
    const status = await getMatchRatingStatusService(matchId, req.userId);
    return res.json(status);
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Get match rating status error",
      "Failed to fetch rating status",
    );
  }
};

/** POST /matches/:matchId/result — Body: { outcome, resultDetail? } */
export const submitMatchResult = async (req, res) => {
  const { matchId } = req.params;
  const { outcome, resultDetail } = req.body;
  if (!outcome || typeof outcome !== "string") {
    return res.status(400).json({ error: "outcome is required" });
  }
  try {
    const result = await submitMatchResultService(matchId, req.userId, { outcome, resultDetail });
    return res.status(201).json({ result });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Submit match result error",
      "Failed to submit match result",
    );
  }
};

/** POST /matches/:matchId/result/confirm */
export const confirmMatchResult = async (req, res) => {
  const { matchId } = req.params;
  try {
    const result = await confirmMatchResultService(matchId, req.userId);
    return res.json(result);
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Confirm match result error",
      "Failed to confirm match result",
    );
  }
};

/** POST /matches/:matchId/result/dispute — Body: { reason, detail? } */
export const disputeMatchResult = async (req, res) => {
  const { matchId } = req.params;
  const { reason, detail } = req.body;
  if (!reason || typeof reason !== "string") {
    return res.status(400).json({ error: "reason is required" });
  }
  try {
    const result = await disputeMatchResultService(matchId, req.userId, reason, detail);
    return res.status(201).json({ dispute: result });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Dispute match result error",
      "Failed to raise dispute",
    );
  }
};

/** PUT /competitive-rating/disputes/:disputeId/resolve — admin-only. Body: { valid, resolution? } */
export const resolveMatchResultDispute = async (req, res) => {
  const { disputeId } = req.params;
  const { valid, resolution } = req.body;
  if (typeof valid !== "boolean") {
    return res.status(400).json({ error: "valid (boolean) is required" });
  }
  try {
    const result = await resolveMatchResultDisputeService(disputeId, req.userId, {
      valid,
      resolution,
    });
    return res.json(result);
  } catch (err) {
    return handleKnownOrUnexpected(res, err, "Resolve dispute error", "Failed to resolve dispute");
  }
};

/** PUT /matches/:matchId/result/correct — admin-only. Body: { outcome, resultDetail?, correctionReason } */
export const correctMatchResult = async (req, res) => {
  const { matchId } = req.params;
  const { outcome, resultDetail, correctionReason } = req.body;
  if (!outcome || typeof outcome !== "string") {
    return res.status(400).json({ error: "outcome is required" });
  }
  try {
    const result = await correctMatchResultService(matchId, req.userId, {
      outcome,
      resultDetail,
      correctionReason,
    });
    return res.json(result);
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Correct match result error",
      "Failed to correct match result",
    );
  }
};

/** GET /competitive-rating/me */
export const getMyCompetitiveRatings = async (req, res) => {
  try {
    const ratings = await getMyCompetitiveRatingsService(req.userId);
    return res.json({ competitiveRatings: ratings });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get my competitive ratings error",
      err,
      "Failed to fetch competitive ratings",
    );
  }
};

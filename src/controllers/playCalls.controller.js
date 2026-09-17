import {
  createPlayCall as createPlayCallService,
  listIncomingPlayCalls as listIncomingPlayCallsService,
  listOutgoingPlayCalls as listOutgoingPlayCallsService,
  getPlayCallById as getPlayCallByIdService,
  getPlayCallByConversationId as getPlayCallByConversationIdService,
  acceptPlayCall as acceptPlayCallService,
  declinePlayCall as declinePlayCallService,
  withdrawPlayCall as withdrawPlayCallService,
  linkPlayCallToMatch as linkPlayCallToMatchService,
} from "../services/playCalls.service.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

const KNOWN_ERROR = {
  SELF_PLAY_CALL: [400, "You cannot send a Play Call to yourself"],
  SPORT_NOT_SELECTED: [
    400,
    "You need to add this sport to your profile before sending a Play Call for it",
  ],
  SPORT_NOT_FOUND: [400, "sportId does not match a known sport"],
  INVALID_FORMAT: [400, "format must be one of: singles, doubles, five_a_side"],
  INVALID_CONTEXT_NOTE: [400, "contextNote must be 280 characters or fewer"],
  SENDER_PROFILE_INCOMPLETE: [400, "Complete your profile before sending a Play Call"],
  USER_NOT_FOUND: [404, "User not found"],
  USER_BLOCKED: [403, "You can't send a Play Call to this user"],
  PLAY_CALL_ALREADY_PENDING: [
    409,
    "You already have a pending Play Call with this player for this sport",
  ],
  PLAY_CALL_NOT_ACCESSIBLE: [404, "Play Call not found"],
  NOT_PLAY_CALL_RECIPIENT: [403, "This Play Call isn't addressed to you"],
  NOT_PLAY_CALL_SENDER: [403, "Only the sender can withdraw a Play Call"],
  PLAY_CALL_NOT_PENDING: [409, "This Play Call is no longer pending"],
  PLAY_CALL_EXPIRED: [409, "This Play Call has expired"],
  PLAY_CALL_NOT_ACCEPTED: [409, "Only an accepted Play Call can be linked to a match"],
  MATCH_NOT_FOUND: [404, "Match not found"],
  NOT_MATCH_CREATOR: [403, "Only the match creator can link it to a Play Call"],
  MATCH_CANCELLED: [400, "A cancelled match cannot be linked to a Play Call"],
  PLAY_CALL_ALREADY_LINKED: [409, "This Play Call is already linked to a different match"],
};

const handleKnownOrUnexpected = (res, err, context, fallback) => {
  const mapped = KNOWN_ERROR[err.message];
  if (mapped) return res.status(mapped[0]).json({ error: mapped[1] });
  return sendUnexpectedError(res, context, err, fallback);
};

/** POST /play-calls — Body: { recipientId, sportId, format?, contextNote? } */
export const createPlayCall = async (req, res) => {
  const { recipientId, sportId, format, contextNote } = req.body;

  if (!recipientId || typeof recipientId !== "string") {
    return res.status(400).json({ error: "recipientId is required" });
  }
  const parsedSportId = Number.parseInt(sportId, 10);
  if (!Number.isFinite(parsedSportId)) {
    return res.status(400).json({ error: "sportId is required" });
  }

  try {
    const playCall = await createPlayCallService(req.userId, recipientId, {
      sportId: parsedSportId,
      format: format ?? null,
      contextNote: contextNote ?? null,
    });
    return res.status(201).json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(res, err, "Create Play Call error", "Failed to send Play Call");
  }
};

/** GET /play-calls/incoming */
export const listIncoming = async (req, res) => {
  try {
    const playCalls = await listIncomingPlayCallsService(req.userId);
    return res.json({ playCalls });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "List incoming Play Calls error",
      err,
      "Failed to fetch Play Calls",
    );
  }
};

/** GET /play-calls/outgoing */
export const listOutgoing = async (req, res) => {
  try {
    const playCalls = await listOutgoingPlayCallsService(req.userId);
    return res.json({ playCalls });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "List outgoing Play Calls error",
      err,
      "Failed to fetch Play Calls",
    );
  }
};

/** GET /play-calls/:id */
export const getPlayCall = async (req, res) => {
  const { id } = req.params;
  try {
    const playCall = await getPlayCallByIdService(id, req.userId);
    return res.json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(res, err, "Get Play Call error", "Failed to fetch Play Call");
  }
};

/**
 * GET /play-calls/by-conversation/:conversationId — Phase P11.6.
 * Returns { playCall: null } (not an error) when this conversation was
 * never associated with a Play Call, or the association exists but the
 * caller isn't its sender/recipient — same "quietly absent, not an
 * authorization error" shape, since the vast majority of DMs are not
 * Play Call conversations at all.
 */
export const getPlayCallByConversation = async (req, res) => {
  const { conversationId } = req.params;
  try {
    const playCall = await getPlayCallByConversationIdService(conversationId, req.userId);
    return res.json({ playCall });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get Play Call by conversation error",
      err,
      "Failed to fetch Play Call",
    );
  }
};

/** POST /play-calls/:id/accept */
export const acceptPlayCall = async (req, res) => {
  const { id } = req.params;
  try {
    const playCall = await acceptPlayCallService(id, req.userId);
    return res.json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Accept Play Call error",
      "Failed to accept Play Call",
    );
  }
};

/** POST /play-calls/:id/decline */
export const declinePlayCall = async (req, res) => {
  const { id } = req.params;
  try {
    const playCall = await declinePlayCallService(id, req.userId);
    return res.json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Decline Play Call error",
      "Failed to decline Play Call",
    );
  }
};

/** DELETE /play-calls/:id — withdraw (sender only) */
export const withdrawPlayCall = async (req, res) => {
  const { id } = req.params;
  try {
    const playCall = await withdrawPlayCallService(id, req.userId);
    return res.json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Withdraw Play Call error",
      "Failed to withdraw Play Call",
    );
  }
};

/** PUT /play-calls/:id/link-match — Body: { matchId }. Phase P11.7. */
export const linkPlayCallToMatch = async (req, res) => {
  const { id } = req.params;
  const { matchId } = req.body;
  if (!matchId || typeof matchId !== "string") {
    return res.status(400).json({ error: "matchId is required" });
  }
  try {
    const playCall = await linkPlayCallToMatchService(id, req.userId, matchId);
    return res.json({ playCall });
  } catch (err) {
    return handleKnownOrUnexpected(
      res,
      err,
      "Link Play Call to match error",
      "Failed to link Play Call to match",
    );
  }
};

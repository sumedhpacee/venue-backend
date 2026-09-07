import {
  createInviteLink,
  getActiveInviteLink,
  revokeInviteLinks,
  previewInviteLink,
  joinViaInviteLink,
  formatInviteLink,
} from "../services/inviteLink.service.js";
import { notifyUser } from "../utils/notify.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";

const ERROR_MAP = {
  NOT_FOUND_OR_NOT_PARTICIPANT: { status: 404, message: "Group not found or you are not a member" },
  CONVERSATION_NOT_FOUND: { status: 404, message: "Conversation not found" },
  NOT_CREATOR: { status: 403, message: "Only the group admin can manage invite links" },
  INVALID_LINK: { status: 404, message: "Invalid invite link" },
  LINK_REVOKED: { status: 410, message: "This invite link has been revoked" },
  LINK_EXPIRED: { status: 410, message: "This invite link has expired" },
  LINK_MAXED: { status: 410, message: "This invite link has reached its usage limit" },
};

const handleError = (res, err, label) => {
  const mapped = ERROR_MAP[err.message];
  if (mapped) return res.status(mapped.status).json({ error: mapped.message });
  return sendUnexpectedError(res, `${label} error`, err);
};

/**
 * GET /conversations/:conversationId/invite-link
 * Get current active invite link. Returns null if none exists.
 * Any group participant can call this.
 */
export const getInviteLink = async (req, res) => {
  const { conversationId } = req.params;
  try {
    const link = await getActiveInviteLink(conversationId, req.userId);
    if (!link) return res.json({ inviteLink: null });
    return res.json({ inviteLink: formatInviteLink(link) });
  } catch (err) {
    return handleError(res, err, "getInviteLink");
  }
};

/**
 * POST /conversations/:conversationId/invite-link
 * Generate a new invite link. Creator only.
 * Body: { expiresAt?: ISO string, maxUses?: number }
 */
export const generateInviteLink = async (req, res) => {
  const { conversationId } = req.params;
  const { expiresAt, maxUses } = req.body;

  try {
    const link = await createInviteLink(conversationId, req.userId, {
      expiresAt: expiresAt ? new Date(expiresAt) : null,
      maxUses: maxUses ? parseInt(maxUses, 10) : null,
    });
    return res.status(201).json({ inviteLink: formatInviteLink(link) });
  } catch (err) {
    return handleError(res, err, "generateInviteLink");
  }
};

/**
 * DELETE /conversations/:conversationId/invite-link
 * Revoke all active invite links. Creator only.
 */
export const revokeInviteLink = async (req, res) => {
  const { conversationId } = req.params;
  try {
    const count = await revokeInviteLinks(conversationId, req.userId);
    return res.json({ revoked: count });
  } catch (err) {
    return handleError(res, err, "revokeInviteLink");
  }
};

/**
 * GET /invite/:token
 * Preview link info (group name, members) — requires auth but no group membership.
 * Used by the join screen before the user accepts.
 */
export const previewLink = async (req, res) => {
  const { token } = req.params;
  try {
    const preview = await previewInviteLink(token);
    return res.json(preview);
  } catch (err) {
    return handleError(res, err, "previewLink");
  }
};

/**
 * POST /invite/:token/join
 * Join the group. Requires auth.
 * Sends a notification to the user to trigger inbox reload via socket.
 */
export const joinViaLink = async (req, res) => {
  const { token } = req.params;
  const userId = req.userId;
  try {
    const result = await joinViaInviteLink(token, userId);

    // Only send notification if user was not already a member
    if (!result.alreadyMember) {
      // Notify the user so their inbox reloads to show the new group
      await notifyUser(userId, {
        type: "group_joined_via_invite",
        title: "You joined a group!",
        message: "Check your inbox for the new chat",
        referenceId: result.conversationId,
        referenceType: "conversation",
      }).catch((err) => {
        // Log but don't fail the request if notification fails
        console.error("Failed to send group_joined_via_invite notification:", err.message);
      });
    }

    return res.json(result);
  } catch (err) {
    return handleError(res, err, "joinViaLink");
  }
};

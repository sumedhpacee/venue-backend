import {
  getUserNotifications as getUserNotificationsService,
  getUnreadCount as getUnreadCountService,
  markAsRead as markAsReadService,
  markAllAsRead as markAllAsReadService,
  deleteNotification as deleteNotificationService,
  getNotificationById,
  updateActionStatus,
} from "../services/notifications.service.js";
import { respondToJoinRequest as respondToJoinRequestService } from "../services/matches.service.js";
import { acceptConnectionRequest, declineConnectionRequest } from "../services/discover.service.js";
import { notifyUser } from "../utils/notify.js";
import { sql } from "../config/db.js";
import { sendUnexpectedError } from "../utils/errorResponse.js";
/**
 * GET /notifications
 * Paginated notification list.
 * Query: ?page=1&limit=20&unread_only=false
 *
 * Each notification in the response includes:
 *   - actions[]  → buttons to render, with { actionKey, label, style }
 *   - iconType   → semantic icon name
 *   - tap        → { screen, params } for card-tap navigation
 *   - timeAgo    → human-readable relative timestamp
 */
export const getNotifications = async (req, res) => {
  const { page = 1, limit = 20, unread_only } = req.query;

  try {
    const result = await getUserNotificationsService(req.userId, {
      page: Math.max(1, parseInt(page, 10) || 1),
      limit: Math.min(50, Math.max(1, parseInt(limit, 10) || 20)),
      unreadOnly: unread_only === "true",
    });

    return res.json(result);
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Get notifications error",
      err,
      "Failed to fetch notifications",
    );
  }
};

/**
 * GET /notifications/unread-count
 */
export const getUnreadCount = async (req, res) => {
  try {
    const count = await getUnreadCountService(req.userId);
    return res.json({ unreadCount: count });
  } catch (err) {
    return sendUnexpectedError(res, "Get unread count error", err, "Failed to fetch unread count");
  }
};

/**
 * PATCH /notifications/:id/read
 */
export const markAsRead = async (req, res) => {
  const { id } = req.params;

  try {
    const success = await markAsReadService(id, req.userId);
    if (!success) return res.status(404).json({ error: "Notification not found" });
    return res.json({ ok: true });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Mark as read error",
      err,
      "Failed to mark notification as read",
    );
  }
};

/**
 * PATCH /notifications/read-all
 */
export const markAllAsRead = async (req, res) => {
  try {
    const count = await markAllAsReadService(req.userId);
    return res.json({ markedRead: count });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Mark all as read error",
      err,
      "Failed to mark notifications as read",
    );
  }
};

/**
 * DELETE /notifications/:id
 */
export const deleteNotification = async (req, res) => {
  const { id } = req.params;

  try {
    const success = await deleteNotificationService(id, req.userId);
    if (!success) return res.status(404).json({ error: "Notification not found" });
    return res.json({ ok: true });
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Delete notification error",
      err,
      "Failed to delete notification",
    );
  }
};

/**
 * PATCH /notifications/:id/action
 * Perform an action on a notification using an opaque actionKey.
 * Body: { actionKey: "accept" | "decline" }
 *
 * The frontend passes exactly what the backend told it via actions[].actionKey.
 * No type-switching or endpoint knowledge required on the frontend.
 */
export const handleNotificationAction = async (req, res) => {
  const { id } = req.params;
  const { actionKey } = req.body;

  if (!actionKey || typeof actionKey !== "string") {
    return res.status(400).json({ error: "actionKey is required" });
  }

  try {
    const notification = await getNotificationById(id, req.userId);
    if (!notification) {
      return res.status(404).json({ error: "Notification not found" });
    }

    if (notification.actionStatus && notification.actionStatus !== "pending") {
      // "chat" actionKey is always allowed — it's just a navigation hint, not a state change
      if (actionKey === "chat") {
        return res.json(await _resolveChatTarget(notification));
      }
      return res.status(400).json({ error: "This notification has already been acted upon" });
    }

    // Also handle "chat" for pending notifications (e.g. connection_accepted which is never "pending")
    if (actionKey === "chat") {
      return res.json(await _resolveChatTarget(notification));
    }

    // ── Route to the right handler based on type ──────────────────────────────
    switch (notification.type) {
      case "match_join_request":
        return await _handleMatchJoinRequest(req, res, notification, actionKey);

      case "connection_request":
        return await _handleConnectionRequest(req, res, notification, actionKey);

      default: {
        // Generic: just record the action status
        const validKeys = ["accept", "decline"];
        if (!validKeys.includes(actionKey)) {
          return res.status(400).json({ error: `Unknown actionKey "${actionKey}"` });
        }
        const newStatus = actionKey === "accept" ? "accepted" : "declined";
        const updated = await updateActionStatus(id, req.userId, newStatus);
        return res.json({ notification: updated });
      }
    }
  } catch (err) {
    return sendUnexpectedError(
      res,
      "Handle notification action error",
      err,
      "Failed to perform action",
    );
  }
};

// ─── Private action handlers ──────────────────────────────────────────────────

async function _handleConnectionRequest(req, res, notification, actionKey) {
  const { id } = req.params;
  if (!["accept", "decline"].includes(actionKey)) {
    return res
      .status(400)
      .json({ error: `Unknown actionKey "${actionKey}" for this notification` });
  }

  try {
    if (actionKey === "accept") {
      const result = await acceptConnectionRequest(notification.referenceId, req.userId);
      const updated = await updateActionStatus(id, req.userId, "accepted");
      await notifyUser(result.requesterId, {
        type: "connection_accepted",
        title: `🎉 ${result.recipientName} accepted your connection request!`,
        message: "You're connected — say hi and set up a game!",
        referenceId: result.connectionId,
        referenceType: "connection",
        actorId: req.userId,
      });
      return res.json({ notification: updated });
    }

    await declineConnectionRequest(notification.referenceId, req.userId);
    const updated = await updateActionStatus(id, req.userId, "declined");
    return res.json({ notification: updated });
  } catch (err) {
    const errorMap = {
      REQUEST_NOT_FOUND: { status: 404, message: "Connection request not found" },
      NOT_RECIPIENT: { status: 403, message: "This request isn't addressed to you" },
      ALREADY_HANDLED: { status: 400, message: "This request has already been handled" },
    };
    const mapped = errorMap[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    throw err;
  }
}

async function _handleMatchJoinRequest(req, res, notification, actionKey) {
  const { id } = req.params;

  if (!["accept", "decline"].includes(actionKey)) {
    return res
      .status(400)
      .json({ error: `Unknown actionKey "${actionKey}" for this notification` });
  }

  const matchAction = actionKey === "accept" ? "accept" : "reject";

  try {
    const result = await respondToJoinRequestService(
      notification.referenceId,
      req.userId,
      matchAction,
    );

    const newStatus = actionKey === "accept" ? "accepted" : "declined";
    const updated = await updateActionStatus(id, req.userId, newStatus);

    // Notify the requester
    await notifyUser(result.requesterId, {
      type: actionKey === "accept" ? "match_request_accepted" : "match_request_rejected",
      title: actionKey === "accept" ? "Join request accepted!" : "Join request declined",
      message:
        actionKey === "accept"
          ? `Your request to join "${result.matchTitle}" was accepted. Get ready to play!`
          : `Your request to join "${result.matchTitle}" was declined.`,
      referenceId: result.matchId,
      referenceType: "match",
      actorId: req.userId,
    });

    // Notify creator if match just became full
    if (result.matchFull) {
      await notifyUser(result.creatorId, {
        type: "match_full",
        title: "Match is full!",
        message: `"${result.matchTitle}" has reached its player limit. All spots are filled.`,
        referenceId: result.matchId,
        referenceType: "match",
      });
    }

    return res.json({
      notification: updated,
      joinRequest: result.joinRequest,
    });
  } catch (err) {
    const errorMap = {
      REQUEST_NOT_FOUND: { status: 404, message: "Join request not found" },
      NOT_MATCH_CREATOR: { status: 403, message: "Only the match creator can respond to requests" },
      REQUEST_ALREADY_HANDLED: { status: 400, message: "This request has already been handled" },
    };
    const mapped = errorMap[err.message];
    if (mapped) return res.status(mapped.status).json({ error: mapped.message });
    throw err;
  }
}

// ─── Resolve which chat to open for a "chat" actionKey ────────────────────────

/**
 * Given a notification, resolve the right chat target:
 * - connection types → actorId (frontend opens a DM)
 * - match_join_request → look up matchId from the join request, return as referenceType: "match"
 * - match/merge types → referenceId IS the matchId
 */
async function _resolveChatTarget(notification) {
  const { type, actorId, referenceId, referenceType } = notification;

  // Match join request: referenceId = join_request UUID, need to resolve to matchId
  if (type === "match_join_request" && referenceType === "join_request") {
    try {
      const rows =
        await sql`SELECT match_id FROM match_join_requests WHERE id = ${referenceId}::uuid LIMIT 1`;
      if (rows.length > 0) {
        return {
          actionKey: "chat",
          actorId,
          referenceId: rows[0].match_id,
          referenceType: "match",
        };
      }
    } catch {
      /* fall through */
    }
  }

  // Match/merge types: referenceId is already the matchId
  if (referenceType === "match") {
    return { actionKey: "chat", actorId, referenceId, referenceType: "match" };
  }

  // Connection types: just return actorId for DM creation
  return { actionKey: "chat", actorId, referenceId, referenceType };
}

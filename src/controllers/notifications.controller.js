import {
  getUserNotifications as getUserNotificationsService,
  getUnreadCount as getUnreadCountService,
  markAsRead as markAsReadService,
  markAllAsRead as markAllAsReadService,
  getNotificationById,
  updateActionStatus,
} from "../services/notifications.service.js";
import { respondToJoinRequest as respondToJoinRequestService } from "../services/matches.service.js";
import { notifyUser } from "../utils/notify.js";

/**
 * GET /notifications
 * Get paginated notifications for the authenticated user.
 * Query: ?page=1&limit=20&unread_only=false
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
    console.error("Get notifications error:", err);
    return res.status(500).json({ error: "Failed to fetch notifications" });
  }
};

/**
 * GET /notifications/unread-count
 * Get count of unread notifications.
 */
export const getUnreadCount = async (req, res) => {
  try {
    const count = await getUnreadCountService(req.userId);
    return res.json({ unreadCount: count });
  } catch (err) {
    console.error("Get unread count error:", err);
    return res.status(500).json({ error: "Failed to fetch unread count" });
  }
};

/**
 * PATCH /notifications/:id/read
 * Mark a single notification as read.
 */
export const markAsRead = async (req, res) => {
  const { id } = req.params;

  try {
    const success = await markAsReadService(id, req.userId);
    if (!success) {
      return res.status(404).json({ error: "Notification not found" });
    }
    return res.json({ message: "Notification marked as read" });
  } catch (err) {
    console.error("Mark as read error:", err);
    return res.status(500).json({ error: "Failed to mark notification as read" });
  }
};

/**
 * PATCH /notifications/read-all
 * Mark all notifications as read for the authenticated user.
 */
export const markAllAsRead = async (req, res) => {
  try {
    const count = await markAllAsReadService(req.userId);
    return res.json({ message: `${count} notification(s) marked as read` });
  } catch (err) {
    console.error("Mark all as read error:", err);
    return res.status(500).json({ error: "Failed to mark notifications as read" });
  }
};

/**
 * PATCH /notifications/:id/action
 * Perform an action on a notification (accept/decline).
 * For match_join_request notifications, this delegates to the matches service.
 * Body: { action: "accept" | "decline" }
 */
export const handleNotificationAction = async (req, res) => {
  const { id } = req.params;
  const { action } = req.body;

  if (!action || !["accept", "decline"].includes(action)) {
    return res.status(400).json({ error: "action must be 'accept' or 'decline'" });
  }

  try {
    // Get the notification to determine what action to take
    const notification = await getNotificationById(id, req.userId);
    if (!notification) {
      return res.status(404).json({ error: "Notification not found" });
    }

    if (notification.actionStatus && notification.actionStatus !== "pending") {
      return res.status(400).json({ error: "This notification has already been acted upon" });
    }

    // Handle based on notification type
    if (notification.type === "match_join_request") {
      // referenceId is the join request ID
      const matchAction = action === "accept" ? "accept" : "reject";

      try {
        const result = await respondToJoinRequestService(
          notification.referenceId,
          req.userId,
          matchAction
        );

        // Update notification action status
        const newStatus = action === "accept" ? "accepted" : "declined";
        await updateActionStatus(id, req.userId, newStatus);

        // Notify the requester about the response
        const notifType =
          action === "accept" ? "match_request_accepted" : "match_request_rejected";
        const notifTitle =
          action === "accept" ? "Join request accepted!" : "Join request declined";
        const notifMessage =
          action === "accept"
            ? `Your request to join "${result.matchTitle}" has been accepted. Get ready to play!`
            : `Your request to join "${result.matchTitle}" has been declined.`;

        await notifyUser(result.requesterId, {
          type: notifType,
          title: notifTitle,
          message: notifMessage,
          meta: `Just now · ${result.sportName || "Match"}`,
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
            meta: `Just now · ${result.sportName || "Match"}`,
            referenceId: result.matchId,
            referenceType: "match",
          });
        }

        return res.json({
          message: `Join request ${newStatus}`,
          joinRequest: result.joinRequest,
        });
      } catch (err) {
        const errorMap = {
          REQUEST_NOT_FOUND: { status: 404, message: "Join request not found" },
          NOT_MATCH_CREATOR: {
            status: 403,
            message: "Only the match creator can respond to requests",
          },
          REQUEST_ALREADY_HANDLED: {
            status: 400,
            message: "This request has already been handled",
          },
        };

        const mapped = errorMap[err.message];
        if (mapped) return res.status(mapped.status).json({ error: mapped.message });

        throw err;
      }
    }

    // For other notification types, just update status
    const newStatus = action === "accept" ? "accepted" : "declined";
    const updated = await updateActionStatus(id, req.userId, newStatus);

    return res.json({
      message: `Notification ${newStatus}`,
      notification: updated,
    });
  } catch (err) {
    console.error("Handle notification action error:", err);
    return res.status(500).json({ error: "Failed to perform action" });
  }
};

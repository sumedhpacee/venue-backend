import { createNotification } from "../services/notifications.service.js";
import { getIO } from "../config/socket.js";

/**
 * Create a persistent notification AND emit it via Socket.IO in one call.
 *
 * @param {string} userId - The recipient user's UUID
 * @param {object} opts - Notification options
 * @param {string} opts.type - Notification type (e.g. 'match_join_request')
 * @param {string} opts.title - Notification title
 * @param {string} opts.message - Notification body text
 * @param {string} [opts.meta] - Context subtitle (e.g. "5 min ago · Football")
 * @param {string} [opts.actionStatus] - 'pending' | 'accepted' | 'declined' | null
 * @param {string} [opts.referenceId] - Related entity UUID (match, join request, etc.)
 * @param {string} [opts.referenceType] - 'match' | 'join_request' | 'connection' | etc.
 * @param {string} [opts.actorId] - Who triggered this notification
 * @returns {Promise<object>} The created notification
 */
export const notifyUser = async (
  userId,
  { type, title, message, meta, actionStatus, referenceId, referenceType, actorId }
) => {
  // 1. Persist to DB
  const notification = await createNotification({
    userId,
    type,
    title,
    message,
    meta,
    actionStatus,
    referenceId,
    referenceType,
    actorId,
  });

  // 2. Emit via Socket.IO for real-time delivery
  const io = getIO();
  if (io) {
    io.to(`user:${userId}`).emit("notification:new", notification);
  }

  return notification;
};

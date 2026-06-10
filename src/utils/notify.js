import { createNotification } from "../services/notifications.service.js";
import { presentNotification } from "./notificationPresenter.js";
import { getIO } from "../config/socket.js";

/**
 * Create a persistent notification AND emit it via Socket.IO in one call.
 * Both the DB record and the real-time socket payload use the presented shape
 * (with `actions`, `iconType`, `tap`, `timeAgo`) so the frontend never needs
 * to know about notification types.
 *
 * @param {string} userId - The recipient user's UUID
 * @param {object} opts
 * @param {string}  opts.type            - Notification type key (e.g. 'match_join_request')
 * @param {string}  opts.title           - Notification title
 * @param {string}  opts.message         - Notification body text
 * @param {string}  [opts.actionStatus]  - 'pending' | null (omit for info-only notifications)
 * @param {string}  [opts.referenceId]   - Related entity UUID
 * @param {string}  [opts.referenceType] - 'match' | 'join_request' | 'booking' | 'conversation'
 * @param {string}  [opts.actorId]       - UUID of the user who triggered this notification
 * @returns {Promise<object>} The presented notification object
 */
export const notifyUser = async (
  userId,
  { type, title, message, actionStatus, referenceId, referenceType, actorId }
) => {
  // 1. Persist to DB (raw row stored without meta — timeAgo is computed on read)
  const raw = await createNotification({
    userId,
    type,
    title,
    message,
    meta: null,          // no longer storing static "X min ago" strings
    actionStatus: actionStatus ?? null,
    referenceId: referenceId ?? null,
    referenceType: referenceType ?? null,
    actorId: actorId ?? null,
  });

  // 2. Build the presentation-ready payload
  const presented = presentNotification(raw);

  // 3. Emit via Socket.IO — client receives the same shape as the REST API
  const io = getIO();
  if (io) {
    io.to(`user:${userId}`).emit("notification:new", presented);
  }

  return presented;
};

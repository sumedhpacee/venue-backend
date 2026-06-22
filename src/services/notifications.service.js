import { sql } from "../config/db.js";
import { presentNotification } from "../utils/notificationPresenter.js";

/**
 * Create a new notification for a user.
 */
export const createNotification = async ({
  userId,
  type,
  title,
  message,
  meta = null,
  actionStatus = null,
  referenceId = null,
  referenceType = null,
  actorId = null,
}) => {
  const rows = await sql`
    INSERT INTO notifications (
      user_id, type, title, message, meta,
      action_status, reference_id, reference_type, actor_id
    )
    VALUES (
      ${userId}, ${type}, ${title}, ${message}, ${meta},
      ${actionStatus}, ${referenceId}, ${referenceType}, ${actorId}
    )
    RETURNING *
  `;

  return formatNotification(rows[0]);
};

/**
 * Get paginated notifications for a user, newest first.
 * Optionally filter to unread only.
 * Includes actor info (display_name, photo_url) for each notification.
 */
export const getUserNotifications = async (
  userId,
  { limit = 20, page = 1, unreadOnly = false } = {},
) => {
  const offset = (page - 1) * limit;

  let whereClause = sql`n.user_id = ${userId}`;
  if (unreadOnly) {
    whereClause = sql`${whereClause} AND n.is_read = FALSE`;
  }

  const rows = await sql`
    SELECT
      n.*,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS actor_display_name,
      u.photo_url    AS actor_photo_url
    FROM notifications n
    LEFT JOIN users u ON u.id = n.actor_id
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE ${whereClause}
    ORDER BY n.created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `;

  const countRows = await sql`
    SELECT COUNT(*)::int AS total
    FROM notifications n
    WHERE ${whereClause}
  `;

  const total = countRows[0]?.total ?? 0;

  return {
    notifications: rows.map((row) => {
      const base = formatNotification(row);
      const actor = row.actor_id
        ? {
            id: row.actor_id,
            displayName: row.actor_display_name,
            photoUrl: row.actor_photo_url,
          }
        : null;
      return presentNotification(base, actor);
    }),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + limit < total,
    },
  };
};

/**
 * Get the count of unread notifications for a user.
 */
export const getUnreadCount = async (userId) => {
  const rows = await sql`
    SELECT COUNT(*)::int AS count
    FROM notifications
    WHERE user_id = ${userId} AND is_read = FALSE
  `;
  return rows[0]?.count ?? 0;
};

/**
 * Mark a single notification as read.
 */
export const markAsRead = async (notificationId, userId) => {
  const rows = await sql`
    UPDATE notifications
    SET is_read = TRUE
    WHERE id = ${notificationId} AND user_id = ${userId}
    RETURNING id
  `;
  return rows.length > 0;
};

/**
 * Mark all notifications as read for a user.
 */
export const markAllAsRead = async (userId) => {
  const rows = await sql`
    UPDATE notifications
    SET is_read = TRUE
    WHERE user_id = ${userId} AND is_read = FALSE
    RETURNING id
  `;
  return rows.length;
};

/**
 * Update the action_status of a notification (e.g. accepted/declined).
 */
export const updateActionStatus = async (notificationId, userId, status) => {
  // Re-join the actor so the returned (presented) notification is complete — its
  // `actor` powers, e.g., the post-accept "Chat" action. Without this the actor
  // is null and the chat target is lost.
  const rows = await sql`
    WITH updated AS (
      UPDATE notifications
      SET action_status = ${status}, is_read = TRUE
      WHERE id = ${notificationId} AND user_id = ${userId}
      RETURNING *
    )
    SELECT
      n.*,
      COALESCE(NULLIF(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), ''), u.display_name) AS actor_display_name,
      u.photo_url AS actor_photo_url
    FROM updated n
    LEFT JOIN users u ON u.id = n.actor_id
    LEFT JOIN profiles p ON p.user_id = u.id
  `;
  if (rows.length === 0) return null;
  const row = rows[0];
  const actor = row.actor_id
    ? { id: row.actor_id, displayName: row.actor_display_name, photoUrl: row.actor_photo_url }
    : null;
  return presentNotification(formatNotification(row), actor);
};

/**
 * Set action_status on every notification that references a given entity
 * (e.g. a connection_request id). Used when a request is resolved out-of-band
 * (auto-accepted by a reciprocal swipe) so its Accept/Decline buttons disappear.
 */
export const updateActionStatusByReference = async (referenceId, status) => {
  await sql`
    UPDATE notifications SET action_status = ${status}
    WHERE reference_id = ${referenceId}::uuid
  `;
};

/**
 * Delete every notification referencing a given entity. Used when a Super Like
 * request is retracted via undo.
 */
export const deleteNotificationsByReference = async (referenceId) => {
  await sql`DELETE FROM notifications WHERE reference_id = ${referenceId}::uuid`;
};

/**
 * Delete a notification.
 */
export const deleteNotification = async (notificationId, userId) => {
  const rows = await sql`
    DELETE FROM notifications
    WHERE id = ${notificationId} AND user_id = ${userId}
    RETURNING id
  `;
  return rows.length > 0;
};

/**
 * Get a single notification by ID (for ownership checks).
 * Returns the raw formatted object (not presented) for internal logic use.
 */
export const getNotificationById = async (notificationId, userId) => {
  const rows = await sql`
    SELECT * FROM notifications
    WHERE id = ${notificationId} AND user_id = ${userId}
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  return formatNotification(rows[0]);
};

// ─── Helpers ──────────────────────────────────────────

const formatNotification = (row) => ({
  id: row.id,
  userId: row.user_id,
  type: row.type,
  title: row.title,
  message: row.message,
  meta: row.meta,
  isRead: row.is_read,
  actionStatus: row.action_status,
  referenceId: row.reference_id,
  referenceType: row.reference_type,
  actorId: row.actor_id,
  createdAt: row.created_at,
});

import express from "express";
import {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  handleNotificationAction,
} from "../controllers/notifications.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

/**
 * @swagger
 * /api/v1/notifications:
 *   get:
 *     summary: Get notifications for the authenticated user
 *     description: |
 *       Returns paginated notifications. Each notification includes a server-computed
 *       `actions` array so the frontend renders buttons without knowing about notification
 *       types. Actions include `{ actionKey, label, style }` where `style` is one of
 *       `positive`, `destructive`, or `neutral`.
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 20, maximum: 50 }
 *       - in: query
 *         name: unread_only
 *         schema: { type: boolean, default: false }
 *     responses:
 *       200:
 *         description: Paginated notification list with presentation fields
 *       401:
 *         description: Missing or invalid token
 */
router.get("/", requireAuth, getNotifications);

/**
 * @swagger
 * /api/v1/notifications/unread-count:
 *   get:
 *     summary: Get count of unread notifications
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: "{ unreadCount: number }"
 */
router.get("/unread-count", requireAuth, getUnreadCount);

/**
 * @swagger
 * /api/v1/notifications/read-all:
 *   patch:
 *     summary: Mark all notifications as read
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: "{ markedRead: number }"
 */
router.patch("/read-all", requireAuth, markAllAsRead);

/**
 * @swagger
 * /api/v1/notifications/{id}/read:
 *   patch:
 *     summary: Mark a single notification as read
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: "{ ok: true }"
 *       404:
 *         description: Notification not found
 */
router.patch("/:id/read", requireAuth, markAsRead);

/**
 * @swagger
 * /api/v1/notifications/{id}:
 *   delete:
 *     summary: Delete a notification
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: "{ ok: true }"
 *       404:
 *         description: Notification not found
 */
router.delete("/:id", requireAuth, deleteNotification);

/**
 * @swagger
 * /api/v1/notifications/{id}/action:
 *   patch:
 *     summary: Perform an action on a notification
 *     description: |
 *       The `actionKey` comes directly from the `actions[]` array in the notification
 *       response — the frontend passes it back as-is. The backend resolves what to do
 *       based on the notification type, so the frontend has no knowledge of the underlying
 *       business logic or which service is called.
 *     tags: [Notifications]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [actionKey]
 *             properties:
 *               actionKey:
 *                 type: string
 *                 description: Opaque key from the notification's actions[] array
 *                 example: "accept"
 *     responses:
 *       200:
 *         description: Action performed, returns updated notification
 *       400:
 *         description: Invalid or already-acted actionKey
 *       404:
 *         description: Notification not found
 */
router.patch("/:id/action", requireAuth, handleNotificationAction);

export default router;

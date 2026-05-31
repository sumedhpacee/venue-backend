import express from "express";
import {
  syncUser,
  lookupEmail,
  checkPhone,
  updateStep,
  completeOnboarding,
  savePhone,
} from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = express.Router();

/**
 * @swagger
 * /api/v1/auth/sync:
 *   post:
 *     summary: Sync or create a user record from a Firebase token
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [firebaseUid, email]
 *             properties:
 *               firebaseUid:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: User synced successfully
 *       400:
 *         description: Missing required fields
 *       500:
 *         description: Server error
 */
router.post("/sync", syncUser);

/**
 * @swagger
 * /api/v1/auth/lookup-email:
 *   post:
 *     summary: Check whether an email is already registered
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Lookup result
 *       400:
 *         description: Missing email
 *       500:
 *         description: Server error
 */
router.post("/lookup-email", lookupEmail);

/**
 * @swagger
 * /api/v1/auth/check-phone:
 *   post:
 *     summary: Check whether a phone number is already in use
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone]
 *             properties:
 *               phone:
 *                 type: string
 *     responses:
 *       200:
 *         description: Phone availability result
 *       400:
 *         description: Missing phone
 *       500:
 *         description: Server error
 */
router.post("/check-phone", checkPhone);

/**
 * @swagger
 * /api/v1/auth/update-step:
 *   post:
 *     summary: Update the current onboarding step for the authenticated user
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [step]
 *             properties:
 *               step:
 *                 type: integer
 *                 description: Onboarding step number
 *     responses:
 *       200:
 *         description: Step updated
 *       400:
 *         description: Invalid step value
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/update-step", requireAuth, updateStep);

/**
 * @swagger
 * /api/v1/auth/complete-onboarding:
 *   post:
 *     summary: Mark onboarding as complete for the authenticated user
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Onboarding marked complete
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/complete-onboarding", requireAuth, completeOnboarding);

/**
 * @swagger
 * /api/v1/auth/save-phone:
 *   post:
 *     summary: Save a phone number for the authenticated user
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone]
 *             properties:
 *               phone:
 *                 type: string
 *     responses:
 *       200:
 *         description: Phone saved
 *       400:
 *         description: Missing or duplicate phone
 *       401:
 *         description: Missing or invalid token
 *       409:
 *         description: Phone already in use
 *       500:
 *         description: Server error
 */
router.post("/save-phone", requireAuth, savePhone);

export default router;

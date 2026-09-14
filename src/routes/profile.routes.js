import express from "express";
import multer from "multer";
import {
  getMyProfile,
  getMyProfileStats,
  getMyProfileMatchesPreview,
  updateMyProfile,
  updateBasicInfo,
  updateSports,
  updateSkill,
  updateLocation,
  updateBio,
  getProfileById,
  uploadProfilePhoto,
  deleteProfilePhoto,
} from "../controllers/profile.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed."));
  },
});

const router = express.Router();

/**
 * @swagger
 * /api/v1/profile/me:
 *   get:
 *     summary: Get the authenticated user's full profile
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profile object
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Profile not found
 *       500:
 *         description: Server error
 */
router.get("/me", requireAuth, getMyProfile);

/**
 * @swagger
 * /api/v1/profile/me/stats:
 *   get:
 *     summary: Get the authenticated user's Profile-screen statistics (matches played, groups count, reliability score)
 *     description: >
 *       Real, derived values — matches played counts matches the user created or
 *       had an accepted join request for, excluding cancelled matches and future
 *       matches. Groups count matches the existing getMyGroups() definition
 *       (squad groups + standalone chat groups the user created). reliabilityScore
 *       is the persisted profiles.reliability_score — the average of
 *       (attended=100, late_cancel=50, no_show=0) across the user's
 *       match_attendance records, recalculated whenever a match creator records
 *       attendance (see matches.service.js's recordMatchAttendance); 0 if the
 *       user has no attendance records yet. Kept separate from GET
 *       /api/v1/profile/me so these computations never add latency to the
 *       auth-bootstrap path.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profile statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 matchesPlayed:
 *                   type: integer
 *                 groupsCount:
 *                   type: integer
 *                 reliabilityScore:
 *                   type: number
 *                   format: float
 *       400:
 *         description: User not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/stats", requireAuth, getMyProfileStats);

/**
 * @swagger
 * /api/v1/profile/me/matches-preview:
 *   get:
 *     summary: Get a small preview of the authenticated user's upcoming and recent matches
 *     description: >
 *       Real, server-filtered/sorted/limited data — matches the user created or has an
 *       accepted join request for, excluding cancelled matches. Upcoming (limit 5, soonest
 *       first) are matches that haven't started yet; recent (limit 4, most recent first)
 *       have already started. This is a lightweight preview for the Profile screen, not
 *       the full all-time list (see GET /api/v1/matches/my/created and /my/joined for that).
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Upcoming and recent match previews
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 upcoming:
 *                   type: array
 *                   items:
 *                     type: object
 *                 recent:
 *                   type: array
 *                   items:
 *                     type: object
 *       400:
 *         description: User not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/matches-preview", requireAuth, getMyProfileMatchesPreview);

/**
 * @swagger
 * /api/v1/profile/me:
 *   put:
 *     summary: Update the authenticated user's full profile
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               age:
 *                 type: integer
 *               gender:
 *                 type: string
 *               city:
 *                 type: string
 *               bio:
 *                 type: string
 *               skillLevel:
 *                 type: string
 *                 enum: [beginner, intermediate, advanced]
 *               sports:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array of sport names
 *     responses:
 *       200:
 *         description: Profile updated
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me", requireAuth, updateMyProfile);

/**
 * @swagger
 * /api/v1/profile/basic:
 *   post:
 *     summary: Update basic info (name, age, gender) during onboarding
 *     description: Requires consentGiven to be true — this step collects age and gender, so the endpoint independently enforces consent rather than trusting client-side gating alone.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [firstName, lastName, age, gender, consentGiven]
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               age:
 *                 type: integer
 *               gender:
 *                 type: string
 *               consentGiven:
 *                 type: boolean
 *                 description: Must be true — the request is rejected otherwise
 *     responses:
 *       200:
 *         description: Basic info saved
 *       400:
 *         description: Missing/invalid fields, or consentGiven was not true
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/basic", requireAuth, updateBasicInfo);

/**
 * @swagger
 * /api/v1/profile/sports:
 *   post:
 *     summary: Update sports selection during onboarding
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sports]
 *             properties:
 *               sports:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array of sport names (e.g. ["Football", "Tennis"])
 *     responses:
 *       200:
 *         description: Sports saved
 *       400:
 *         description: Invalid sports array
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/sports", requireAuth, updateSports);

/**
 * @swagger
 * /api/v1/profile/skill:
 *   post:
 *     summary: Update skill level during onboarding
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [skillLevel]
 *             properties:
 *               skillLevel:
 *                 type: string
 *                 enum: [beginner, intermediate, advanced]
 *     responses:
 *       200:
 *         description: Skill level saved
 *       400:
 *         description: Invalid skill level
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/skill", requireAuth, updateSkill);

/**
 * @swagger
 * /api/v1/profile/location:
 *   post:
 *     summary: Update city/location during onboarding
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [city]
 *             properties:
 *               city:
 *                 type: string
 *     responses:
 *       200:
 *         description: Location saved
 *       400:
 *         description: Missing city
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/location", requireAuth, updateLocation);

/**
 * @swagger
 * /api/v1/profile/bio:
 *   post:
 *     summary: Update bio during onboarding
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [bio]
 *             properties:
 *               bio:
 *                 type: string
 *     responses:
 *       200:
 *         description: Bio saved
 *       400:
 *         description: Missing bio
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/bio", requireAuth, updateBio);

/**
 * @swagger
 * /api/v1/profile/photo:
 *   put:
 *     summary: Upload or replace the authenticated user's profile photo
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [photo]
 *             properties:
 *               photo:
 *                 type: string
 *                 format: binary
 *                 description: Image file (max 5 MB)
 *     responses:
 *       200:
 *         description: Photo uploaded, returns the Cloudinary URL
 *       400:
 *         description: No file provided or invalid file type
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/photo", requireAuth, upload.single("photo"), uploadProfilePhoto);

/**
 * @swagger
 * /api/v1/profile/photo:
 *   delete:
 *     summary: Remove the authenticated user's profile photo
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Photo removed
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/photo", requireAuth, deleteProfilePhoto);

/**
 * @swagger
 * /api/v1/profile/{userId}:
 *   get:
 *     summary: Get a public-safe profile for any user
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Public profile
 *       404:
 *         description: Profile not found
 *       401:
 *         description: Missing or invalid token
 */
router.get("/:userId", requireAuth, getProfileById);

export default router;

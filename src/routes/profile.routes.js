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
  getMyProfilePhotos,
  uploadMyProfilePhotos,
  deleteMyProfilePhoto,
  reorderMyProfilePhotos,
  getMyProfilePlayingAreas,
  addMyProfilePlayingArea,
  updateMyProfilePlayingArea,
  deleteMyProfilePlayingArea,
  reorderMyProfilePlayingAreas,
  getMyProfileAvailability,
  addMyProfileAvailabilityWindow,
  updateMyProfileAvailabilityWindow,
  deleteMyProfileAvailabilityWindow,
  getMyProfileSportSkills,
  updateMyProfileSportSkill,
  deleteMyProfileSportSkill,
  deleteMyAccount,
} from "../controllers/profile.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { accountDeleteLimiter } from "../middleware/rateLimit.middleware.js";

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
 * /api/v1/profile/me:
 *   delete:
 *     summary: Permanently deactivate the authenticated user's own account (Phase P12)
 *     description: >
 *       Soft-deletes the account — never a hard row delete. Always
 *       operates on the authenticated identity (req.userId); there is no
 *       way to target another user's account. Any pending Play Calls
 *       involving this user are resolved (outgoing -> withdrawn, incoming
 *       -> declined). Private preference data (photos, playing areas,
 *       availability, sport skills, sport selections, profile row) is
 *       deleted; the users row itself is de-identified (email/phone/
 *       display name/photo cleared) and marked deleted_at. Relationship/
 *       history records other users still need (chat, match history,
 *       competitive rating, notifications) are left untouched. The
 *       underlying Firebase Auth credential is also deleted on a
 *       best-effort basis. This action is irreversible from the client.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Account deleted
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: Account not found (already deleted)
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Server error
 */
router.delete("/me", requireAuth, accountDeleteLimiter, deleteMyAccount);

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
 * /api/v1/profile/me/photos:
 *   get:
 *     summary: Get the authenticated user's gallery photos, ordered for display
 *     description: >
 *       Fully separate from the single profile avatar (GET/PUT/DELETE /profile/photo)
 *       — this is the multi-photo gallery, backed by its own profile_photos table.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Gallery photos, ordered by position ascending
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 photos:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string, format: uuid }
 *                       photoUrl: { type: string }
 *                       position: { type: integer }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/photos", requireAuth, getMyProfilePhotos);

/**
 * @swagger
 * /api/v1/profile/me/photos:
 *   post:
 *     summary: Upload one or more gallery photos
 *     description: >
 *       Multipart field name "photos" (repeatable). No maximum count. Uploaded
 *       files are sent to Cloudinary in parallel; if any fails, every file that
 *       DID upload in this request is destroyed before the error is returned
 *       (never leaves orphaned Cloudinary assets). New photos are appended
 *       after the user's current highest position.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               photos:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *     responses:
 *       201:
 *         description: Updated gallery photo list
 *       400:
 *         description: No image files provided
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error (including a partial-upload failure — no assets are orphaned)
 */
router.post("/me/photos", requireAuth, upload.array("photos"), uploadMyProfilePhotos);

/**
 * @swagger
 * /api/v1/profile/me/photos/{photoId}:
 *   delete:
 *     summary: Delete one of the authenticated user's gallery photos
 *     description: >
 *       Ownership-scoped (WHERE id = photoId AND user_id = the caller) — a
 *       photo id belonging to another user returns 404, not 403. Removes the
 *       DB row and best-effort destroys the Cloudinary asset via its stored
 *       public_id.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: photoId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Photo removed
 *       404:
 *         description: Photo not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/me/photos/:photoId", requireAuth, deleteMyProfilePhoto);

/**
 * @swagger
 * /api/v1/profile/me/photos/order:
 *   put:
 *     summary: Reorder the authenticated user's gallery photos
 *     description: >
 *       `order` must be exactly the caller's complete current set of photo ids,
 *       each exactly once — a foreign id, a duplicate, or an incomplete set is
 *       rejected before anything is written (no partial reorder).
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [order]
 *             properties:
 *               order:
 *                 type: array
 *                 items: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Reordered gallery photo list
 *       400:
 *         description: Empty order, duplicate ids, a foreign id, or an incomplete set
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me/photos/order", requireAuth, reorderMyProfilePhotos);

/**
 * @swagger
 * /api/v1/profile/me/playing-areas:
 *   get:
 *     summary: Get the authenticated user's preferred playing areas, ordered for display
 *     description: >
 *       Independent of profiles.latitude/longitude (the user's own single
 *       "home point", used by Discover) — this is a separate, ordered list
 *       of named locations, backed by its own profile_playing_areas table.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Playing areas, ordered by position ascending
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 areas:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string, format: uuid }
 *                       name: { type: string }
 *                       latitude: { type: number }
 *                       longitude: { type: number }
 *                       position: { type: integer }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/playing-areas", requireAuth, getMyProfilePlayingAreas);

/**
 * @swagger
 * /api/v1/profile/me/playing-areas:
 *   post:
 *     summary: Add a preferred playing area
 *     description: >
 *       No geocoding — the client supplies name and coordinates directly.
 *       No maximum count. Appended after the user's current highest position.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, latitude, longitude]
 *             properties:
 *               name: { type: string, example: "Kharadi" }
 *               latitude: { type: number, example: 18.553 }
 *               longitude: { type: number, example: 73.947 }
 *     responses:
 *       201:
 *         description: Created playing area
 *       400:
 *         description: Invalid/missing name, latitude, or longitude
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/me/playing-areas", requireAuth, addMyProfilePlayingArea);

/**
 * @swagger
 * /api/v1/profile/me/playing-areas/order:
 *   put:
 *     summary: Reorder the authenticated user's playing areas
 *     description: >
 *       `order` must be exactly the caller's complete current set of area
 *       ids, each exactly once — a foreign id, a duplicate, or an
 *       incomplete set is rejected before anything is written.
 *
 *       Registered BEFORE PUT /me/playing-areas/:areaId below — both are PUT
 *       on the same base path, and Express matches in registration order, so
 *       this literal "/order" route must come first or :areaId would swallow
 *       it (treating the literal string "order" as an area id).
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [order]
 *             properties:
 *               order:
 *                 type: array
 *                 items: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Reordered playing area list
 *       400:
 *         description: Empty order, duplicate ids, a foreign id, or an incomplete set
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me/playing-areas/order", requireAuth, reorderMyProfilePlayingAreas);

/**
 * @swagger
 * /api/v1/profile/me/playing-areas/{areaId}:
 *   put:
 *     summary: Update one of the authenticated user's playing areas
 *     description: >
 *       Partial update, same convention as PUT /profile/me — only fields
 *       present in the body are validated and changed. Ownership-scoped;
 *       a foreign areaId returns 404, not 403.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: areaId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string, example: "Viman Nagar" }
 *               latitude: { type: number, example: 18.567 }
 *               longitude: { type: number, example: 73.914 }
 *     responses:
 *       200:
 *         description: Updated playing area
 *       400:
 *         description: No fields provided, or an invalid field value
 *       404:
 *         description: Playing area not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me/playing-areas/:areaId", requireAuth, updateMyProfilePlayingArea);

/**
 * @swagger
 * /api/v1/profile/me/playing-areas/{areaId}:
 *   delete:
 *     summary: Delete one of the authenticated user's playing areas
 *     description: >
 *       Ownership-scoped (WHERE id = areaId AND user_id = the caller) — a
 *       foreign areaId returns 404, not 403. Remaining areas' positions are
 *       renormalized to stay contiguous starting at 0, atomically with the
 *       delete.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: areaId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Playing area removed
 *       404:
 *         description: Playing area not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/me/playing-areas/:areaId", requireAuth, deleteMyProfilePlayingArea);

/**
 * @swagger
 * /api/v1/profile/me/availability:
 *   get:
 *     summary: Get the authenticated user's recurring weekly availability windows
 *     description: >
 *       Preference data only — never used by Discover, match filtering, or
 *       venue search. Ordered by day_of_week ascending, then start_time
 *       ascending. A day with no windows means unavailable that day; there
 *       is no separate "unavailable" flag/row. Independent of
 *       profiles.latitude/longitude, travel_radius_km, and the gallery/
 *       playing-areas sections above.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Availability windows, ordered by day then start time
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 windows:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id: { type: string, format: uuid }
 *                       dayOfWeek: { type: integer, minimum: 0, maximum: 6, description: "0=Sunday .. 6=Saturday" }
 *                       startTime: { type: string, example: "19:00:00" }
 *                       endTime: { type: string, example: "22:00:00" }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/availability", requireAuth, getMyProfileAvailability);

/**
 * @swagger
 * /api/v1/profile/me/availability:
 *   post:
 *     summary: Add a recurring weekly availability window
 *     description: >
 *       Multiple windows per day are allowed; overlapping windows for the
 *       same day are rejected (both at the API layer and, independently, by
 *       a database exclusion constraint). No maximum number of windows.
 *       Overnight ranges (endTime not after startTime) are not supported.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [dayOfWeek, startTime, endTime]
 *             properties:
 *               dayOfWeek: { type: integer, minimum: 0, maximum: 6, example: 1 }
 *               startTime: { type: string, example: "19:00" }
 *               endTime: { type: string, example: "22:00" }
 *     responses:
 *       201:
 *         description: Created availability window
 *       400:
 *         description: Invalid dayOfWeek/time, non-positive range, or an overlapping window
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.post("/me/availability", requireAuth, addMyProfileAvailabilityWindow);

/**
 * @swagger
 * /api/v1/profile/me/availability/{windowId}:
 *   put:
 *     summary: Update one of the authenticated user's availability windows
 *     description: >
 *       Partial update, same convention as playing areas — only fields
 *       present in the body are validated and changed. Ownership-scoped; a
 *       foreign windowId returns 404, not 403.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: windowId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               dayOfWeek: { type: integer, minimum: 0, maximum: 6 }
 *               startTime: { type: string, example: "19:30" }
 *               endTime: { type: string, example: "21:30" }
 *     responses:
 *       200:
 *         description: Updated availability window
 *       400:
 *         description: No fields provided, an invalid field value, an invalid resulting time range, or an overlap
 *       404:
 *         description: Availability window not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me/availability/:windowId", requireAuth, updateMyProfileAvailabilityWindow);

/**
 * @swagger
 * /api/v1/profile/me/availability/{windowId}:
 *   delete:
 *     summary: Delete one of the authenticated user's availability windows
 *     description: >
 *       Ownership-scoped (WHERE id = windowId AND user_id = the caller) — a
 *       foreign windowId returns 404, not 403.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: windowId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Availability window removed
 *       404:
 *         description: Availability window not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/me/availability/:windowId", requireAuth, deleteMyProfileAvailabilityWindow);

/**
 * @swagger
 * /api/v1/profile/me/sport-skills:
 *   get:
 *     summary: Get the authenticated user's sport-specific skill ratings
 *     description: >
 *       Independent of the global profiles.skill_level (still returned as
 *       the top-level `skillLevel` field on GET /profile/me — unchanged,
 *       used as a fallback by Discover/Matches/Chat). One row per sport the
 *       user has explicitly rated; a sport in their Sports list with no
 *       rating simply has no entry here.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sport-specific skills, ordered by sport name
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 skills:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       sportId: { type: integer }
 *                       sportName: { type: string }
 *                       skillLevel: { type: string, enum: [beginner, intermediate, advanced] }
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.get("/me/sport-skills", requireAuth, getMyProfileSportSkills);

/**
 * @swagger
 * /api/v1/profile/me/sport-skills/{sportId}:
 *   put:
 *     summary: Set (create or update) the authenticated user's skill for one sport
 *     description: >
 *       Upsert — creates the rating if none exists yet, updates it
 *       otherwise (UNIQUE(user_id, sport_id) backs this at the DB level).
 *       The sport must already be in the user's Sports list (user_sports,
 *       managed by POST /profile/sports and PUT /profile/me's `sports`
 *       field) — rating a sport you haven't selected is rejected.
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: sportId
 *         required: true
 *         schema: { type: integer }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [skillLevel]
 *             properties:
 *               skillLevel: { type: string, enum: [beginner, intermediate, advanced] }
 *     responses:
 *       200:
 *         description: Created or updated sport skill
 *       400:
 *         description: Invalid sportId/skillLevel, or the sport isn't in the user's Sports list
 *       404:
 *         description: Sport not found
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.put("/me/sport-skills/:sportId", requireAuth, updateMyProfileSportSkill);

/**
 * @swagger
 * /api/v1/profile/me/sport-skills/{sportId}:
 *   delete:
 *     summary: Remove the authenticated user's skill rating for one sport
 *     description: >
 *       Removes only the sport-skill rating — never removes the sport
 *       itself from the user's Sports list (user_sports is unaffected).
 *     tags: [Profile]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: sportId
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200:
 *         description: Sport skill removed
 *       404:
 *         description: Sport skill not found (or not yours)
 *       401:
 *         description: Missing or invalid token
 *       500:
 *         description: Server error
 */
router.delete("/me/sport-skills/:sportId", requireAuth, deleteMyProfileSportSkill);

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

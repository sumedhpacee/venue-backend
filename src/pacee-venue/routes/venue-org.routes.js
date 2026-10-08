import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import { getOrg, patchOrg, archiveOrg } from "../controllers/venue-org.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("org.read"), getOrg);
router.patch("/", requirePermission("org.update"), patchOrg);
router.post("/archive", requirePermission("org.update"), archiveOrg);

export default router;

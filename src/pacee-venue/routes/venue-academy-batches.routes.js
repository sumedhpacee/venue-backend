import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-academies.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.patch("/:id", requirePermission("academies.manage"), c.updateBatch);
router.post("/:id/archive", requirePermission("academies.manage"), c.archiveBatch);

router.get("/:id/roster", requirePermission("academies.read"), c.listRoster);
router.post("/:id/roster", requirePermission("academies.manage"), c.addRosterMember);
router.delete("/:id/roster/:memberId", requirePermission("academies.manage"), c.removeRosterMember);

export default router;

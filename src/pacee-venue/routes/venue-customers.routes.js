import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  listCustomers,
  walkIn,
  patchGuestStatus,
  customerHistory,
} from "../controllers/venue-customers.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("customers.read"), listCustomers);
router.post("/walk-in", requirePermission("customers.write"), walkIn);
router.put("/guests/:id", requirePermission("customers.write"), patchGuestStatus);
router.get("/:id/history", requirePermission("customers.read"), customerHistory);

export default router;

import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-setup.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/hours", requirePermission("venue_setup.read"), c.getHours);
router.put("/hours", requirePermission("venue_setup.manage"), c.putHours);

router.get("/settings", requirePermission("venue_setup.read"), c.getSettings);
router.patch("/settings", requirePermission("venue_setup.manage"), c.patchSettings);

router.get("/policies", requirePermission("venue_setup.read"), c.listPolicies);
router.post("/policies", requirePermission("venue_setup.manage"), c.createPolicy);
router.patch("/policies/:id", requirePermission("venue_setup.manage"), c.patchPolicy);

router.get("/legal-entities", requirePermission("venue_setup.read"), c.listLegalEntities);
router.post("/legal-entities", requirePermission("venue_setup.manage"), c.createLegalEntity);
router.get("/legal-entities/:id", requirePermission("venue_setup.read"), c.getLegalEntity);
router.patch("/legal-entities/:id", requirePermission("venue_setup.manage"), c.patchLegalEntity);

router.get("/bank-accounts", requirePermission("venue_setup.read"), c.listBankAccounts);
router.post("/bank-accounts", requirePermission("venue_setup.manage"), c.createBankAccount);
router.get("/bank-accounts/:id", requirePermission("venue_setup.read"), c.getBankAccount);
router.patch("/bank-accounts/:id", requirePermission("venue_setup.manage"), c.patchBankAccount);
router.post("/bank-accounts/:id/set-primary", requirePermission("venue_setup.manage"), c.setPrimaryBankAccount);

export default router;

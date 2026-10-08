import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import * as c from "../controllers/venue-ad-wallet.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("ad_wallet.read"), c.getAdWallet);
router.post("/", requirePermission("ad_wallet.post"), c.postAdWalletEntry);

export default router;

import express from "express";
import { requireVenueAuth } from "../../middleware/venue-auth.middleware.js";
import { loadVenueAccess, requirePermission } from "../middleware/venue-rbac.middleware.js";
import {
  getInvoices,
  getSingleInvoice,
  createNewInvoice,
  patchInvoice,
  postVoidInvoice,
} from "../controllers/venue-invoices.controller.js";

const router = express.Router();
router.use(requireVenueAuth, loadVenueAccess);

router.get("/", requirePermission("invoices.read"), getInvoices);
router.post("/", requirePermission("invoices.write"), createNewInvoice);
router.patch("/:id", requirePermission("invoices.write"), patchInvoice);
router.post("/:id/void", requirePermission("invoices.write"), postVoidInvoice);
router.get("/:id", requirePermission("invoices.read"), getSingleInvoice);

export default router;

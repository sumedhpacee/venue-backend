import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  getInvoices,
  getSingleInvoice,
  createNewInvoice,
} from "../controllers/venue-invoices.controller.js";

const router = express.Router();
router.use(requireVenueAuth);

router.get("/",       getInvoices);
router.get("/:id",    getSingleInvoice);
router.post("/",      createNewInvoice);

export default router;

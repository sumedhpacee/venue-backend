import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  listCustomers,
  walkIn,
  patchGuestStatus,
  customerHistory,
} from "../controllers/venue-customers.controller.js";

const router = express.Router();
router.use(requireVenueAuth);

router.get("/",                listCustomers);
router.post("/walk-in",        walkIn);
router.put("/guests/:id",      patchGuestStatus);
router.get("/:id/history",     customerHistory);

export default router;

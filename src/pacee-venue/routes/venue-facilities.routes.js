import express               from "express";
import { requireVenueAuth }  from "../../middleware/venue-auth.middleware.js";
import {
  listFacilities,
  addFacility,
  editFacility,
  listAllocations,
  addAllocation,
  removeAllocation,
} from "../controllers/venue-facilities.controller.js";

const router = express.Router();
router.use(requireVenueAuth);

router.get("/",                               listFacilities);
router.post("/",                              addFacility);
router.put("/:id",                            editFacility);
router.get("/:id/allocations",                listAllocations);
router.post("/:id/allocations",               addAllocation);
router.delete("/:id/allocations/:allocId",    removeAllocation);

export default router;

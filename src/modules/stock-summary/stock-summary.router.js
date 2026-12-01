import { requireConnectedConnector } from "../../middlewares/connectedConnector.middleware.js";
import express from "express";
import { requireClientApiKey } from "../../middlewares/clientApiKey.middleware.js";
import {
  getStockSummary,
  getStockSummaryStatus,
} from "./stock-summary.controller.js";

const router = express.Router();
router.post("/", requireClientApiKey, requireConnectedConnector, getStockSummary);
router.get("/:requestId/status", requireClientApiKey, getStockSummaryStatus);
export default router;

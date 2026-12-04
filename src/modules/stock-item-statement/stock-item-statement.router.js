import express from "express";
import { requireClientApiKey } from "../../middlewares/clientApiKey.middleware.js";
import { requireConnectedConnector } from "../../middlewares/connectedConnector.middleware.js";
import {
  getStockItemStatement,
  getStockItemStatementPdf,
  getStockItemStatementStatus,
} from "./stock-item-statement.controller.js";

const router = express.Router();
router.post("/", requireClientApiKey, requireConnectedConnector, getStockItemStatement);
router.post("/pdf", requireClientApiKey, requireConnectedConnector, getStockItemStatementPdf);
router.get("/:requestId/status", requireClientApiKey, getStockItemStatementStatus);
export default router;

import express from "express";
import { requireClientApiKey } from "../../middlewares/clientApiKey.middleware.js";
import { requireConnectedConnector } from "../../middlewares/connectedConnector.middleware.js";
import {
  getOutstanding,
  getOutstandingByGroup,
  getOutstandingByGroupPdf,
  getOutstandingPdf,
  getOutstandingStatus,
  getOutstandingTotal,
  getOutstandingHierarchyBills,
  getOutstandingHierarchyBillsStatus,
} from "./outstanding.controller.js";
const router = express.Router();
router.post("/", requireClientApiKey, requireConnectedConnector, getOutstanding);
router.post("/byGroup", requireClientApiKey, requireConnectedConnector, getOutstandingByGroup);
router.post("/byGroup/pdf", requireClientApiKey, requireConnectedConnector, getOutstandingByGroupPdf);
router.get("/byGroup/:requestId/status", requireClientApiKey, getOutstandingHierarchyBillsStatus);
router.post("/byGroup/bills", requireClientApiKey, requireConnectedConnector, getOutstandingHierarchyBills);
router.get("/byGroup/bills/:requestId/status", requireClientApiKey, getOutstandingHierarchyBillsStatus);
router.post("/total", requireClientApiKey, requireConnectedConnector, getOutstandingTotal);
router.post("/pdf", requireClientApiKey, requireConnectedConnector, getOutstandingPdf);
router.get("/:requestId/status", requireClientApiKey, getOutstandingStatus);
export default router;

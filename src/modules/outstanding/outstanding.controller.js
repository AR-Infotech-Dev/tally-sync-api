import { createReportHandlers } from "../../shared/http/reportHandlers.js";
import {
  requestOutstanding,
  requestOutstandingTotal,
  readOutstanding,
  requestOutstandingHierarchyBills,
  readOutstandingHierarchyBills,
} from "./outstanding.service.js";
import {
  validateOutstanding,
  validateOutstandingTotal,
  validateOutstandingHierarchyBills,
} from "./outstanding.validator.js";
import { generateOutstandingPdf } from "./outstanding-pdf.service.js";
import { generateOutstandingGroupPdf, outstandingGroupPdfFilename } from "./outstanding-group-pdf.service.js";

const handlers = createReportHandlers({
  label: "Outstanding",
  validate: validateOutstanding,
  request: requestOutstanding,
  read: readOutstanding,
  resultKey: "outstanding",
  generatePdf: (report, body) => generateOutstandingPdf({ ...report, pdf_options: body }),
  filename: () => "outstanding.pdf",
  statusDetails: false,
  missingJobCode: 2012,
  missingJobStatus: 502,
  messages: {
    validation: "company_id and ledger_name or dealer_code are required.",
    notFound: "Outstanding lookup failed.",
    statusNotFound: "Outstanding job not found.",
    timeout: "Connector did not return Outstanding report before timeout.",
    failure: "Outstanding lookup failed.",
    success: "Outstanding report retrieved from local synced database.",
  },
});
export const getOutstanding = createReportHandlers({
  label: "Outstanding total",
  validate: validateOutstandingTotal,
  request: requestOutstandingTotal,
  resultKey: "outstanding",
  missingJobCode: 2012,
  missingJobStatus: 502,
}).json;
export const getOutstandingTotal = getOutstanding;
const hierarchyHandlers = createReportHandlers({
  label: "Dynamic group bills",
  validate: validateOutstandingHierarchyBills,
  request: requestOutstandingHierarchyBills,
  read: readOutstandingHierarchyBills,
  resultKey: "outstanding",
  generatePdf: generateOutstandingGroupPdf,
  filename: outstandingGroupPdfFilename,
  missingJobCode: 2012,
  missingJobStatus: 502,
  messages: { success: "Matching group bill-wise Outstanding retrieved from the synced local cache." },
});
export const getOutstandingByGroup = hierarchyHandlers.json;
export const getOutstandingByGroupPdf = hierarchyHandlers.pdf;
export const getOutstandingHierarchyBills = hierarchyHandlers.json;
export const getOutstandingHierarchyBillsStatus = hierarchyHandlers.status;
export const getOutstandingPdf = handlers.pdf;
export const getOutstandingStatus = handlers.status;

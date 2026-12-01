import { createReportHandlers } from "../../shared/http/reportHandlers.js";
import { validateStockSummary } from "./stock-summary.validator.js";
import { requestStockSummary, readStockSummary } from "./stock-summary.service.js";

const handlers = createReportHandlers({
  label: "Stock Summary",
  validate: validateStockSummary,
  request: requestStockSummary,
  read: readStockSummary,
  resultKey: "summary",
  messages: {
    validation: "Invalid stock summary request.",
    failure: "stock summary lookup failed.",
    missingResult: "Connector returned no stock summary.",
    success: "Stock summary retrieved from local synced database.",
  },
});
export const getStockSummary = handlers.json;
export const getStockSummaryStatus = handlers.status;

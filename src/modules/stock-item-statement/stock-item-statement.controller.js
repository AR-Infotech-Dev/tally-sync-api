import { createReportHandlers } from "../../shared/http/reportHandlers.js";
import { validateStockItemStatement } from "./stock-item-statement.validator.js";
import { requestStockItemStatement, readStockItemStatement } from "./stock-item-statement.service.js";
import {
  generateStockItemStatementPdf,
  stockItemStatementPdfFilename,
} from "./stock-item-statement-pdf.service.js";

const handlers = createReportHandlers({
  label: "Stock Item Statement",
  validate: validateStockItemStatement,
  request: requestStockItemStatement,
  read: readStockItemStatement,
  resultKey: "statement",
  generatePdf: generateStockItemStatementPdf,
  filename: stockItemStatementPdfFilename,
  messages: {
    validation: "Invalid Stock Item Statement request.",
    failure: "Stock Item Statement lookup failed.",
    missingResult: "Connector returned no Stock Item Statement.",
    success: "Stock Item Statement retrieved from local synced cache.",
  },
});

export const getStockItemStatement = handlers.json;
export const getStockItemStatementPdf = handlers.pdf;
export const getStockItemStatementStatus = handlers.status;

import {
  requestConnectorReport,
  readConnectorReport,
} from "../connector-jobs/connector-job.service.js";

export function requestStockSummary (clientId, input, shouldStop) {
  const lookup = {
    item_code: input.item_code.trim(),
    from_date: input.from_date,
    to_date: input.to_date,
    ...(input.company ? { company: input.company.trim() } : {}),
    ...(input.company_id ? { company_id: input.company_id.trim() } : {}),
  };
  return requestConnectorReport(clientId, lookup, "stock_summary", shouldStop);
}

export const readStockSummary = (clientId, requestId) =>
  readConnectorReport(clientId, requestId, "stock_summary");

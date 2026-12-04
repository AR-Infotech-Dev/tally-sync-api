import {
  requestConnectorReport,
  readConnectorReport,
} from "../connector-jobs/connector-job.service.js";

export function requestStockItemStatement(clientId, input, shouldStop) {
  const lookup = {
    item_code: input.item_code.trim(),
    from_date: input.from_date,
    to_date: input.to_date,
    ...(input.company ? { company: input.company.trim() } : {}),
    company_id: input.company_id.trim(),
  };
  return requestConnectorReport(clientId, lookup, "stock_item_statement", shouldStop);
}

export const readStockItemStatement = (clientId, requestId) =>
  readConnectorReport(clientId, requestId, "stock_item_statement");

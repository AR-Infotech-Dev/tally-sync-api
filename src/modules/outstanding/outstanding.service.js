import {
  requestConnectorReport,
  readConnectorReport,
} from "../connector-jobs/connector-job.service.js";

export function requestOutstanding (clientId, input, shouldStop) {
  const lookup = { ...input, total_only: false, group_only: false, group_hierarchy_bills: false, cached_group_hierarchy_bills: false };
  return requestConnectorReport(clientId, lookup, "outstanding", shouldStop);
}

export async function requestOutstandingTotal (clientId, input, shouldStop) {
  const lookup = { ...input, total_only: true, group_only: false, group_hierarchy_bills: false, cached_group_hierarchy_bills: false };
  const result = await requestConnectorReport(clientId, lookup, "outstanding", shouldStop);
  const report = result.request?.tally_result?.outstanding;
  if (report && Object.hasOwn(report, "bills"))
    throw Object.assign(
      new Error("Update the Connector to retrieve the ledger outstanding total."),
      {
        apiCode: 2012,
        status: 409,
      },
    );
  return result;
}

export function createOutstandingByGroupRequester(request = requestConnectorReport) {
  return createOutstandingHierarchyBillsRequester(request);
}
export const requestOutstandingByGroup = createOutstandingByGroupRequester();
export function createOutstandingHierarchyBillsRequester(request = requestConnectorReport) {
  return async (clientId, input, shouldStop) => {
    const lookup = { ...input, group: (input.group || input.group_name).trim(),
      group_only: true, group_hierarchy_bills: false, cached_group_hierarchy_bills: true,
      include_bills: true, include_subgroups: true, apply_ageing: input.apply_ageing ?? "no",
      total_only: false, reference: (input.referece ?? input.reference ?? "").trim() };
    const result = await request(clientId, lookup, "outstanding", shouldStop, {
      timeoutEnv: "OUTSTANDING_RESPONSE_TIMEOUT_MS", timeoutDefault: 15000,
    });
    const report = result.request?.tally_result?.outstanding;
    if (report && (report.source !== "local_sqlite" || report.company_id !== lookup.company_id ||
        typeof report.group !== "string" || report.group.trim().toLowerCase() !== lookup.group.toLowerCase() ||
        report.includes_subgroups !== true ||
        report.bills_complete !== true || !Array.isArray(report.ledgers) || Object.hasOwn(report, "pagination") ||
        report.totals_scope !== "matching_bills" || report.referece !== (lookup.reference || null) ||
        report.ledgers.some(ledger => !ledger || !Array.isArray(ledger.bills) || !Array.isArray(ledger.group_path))))
      throw Object.assign(new Error("Update the Connector to retrieve dynamic group bill-wise Outstanding."),
        { status: 409, apiCode: 2012 });
    if (report && lookup.apply_ageing === "yes" && !hasReportAgeing(report))
      throw Object.assign(new Error("Update the Connector to retrieve bill-date ageing from the synced local cache."),
        { status: 409, apiCode: 2012 });
    return result;
  };
}
function hasReportAgeing(report) {
  if (!hasBillDateAgeing(report.ageing, report.as_of_date)) return false;
  return report.ledgers.every(ledger => hasBillDateAgeing(ledger.ageing, report.as_of_date) &&
    ledger.bills.every(bill => Number.isInteger(bill.age_days) && bill.age_days >= 0 &&
      report.ageing.buckets.some(bucket => bucket.label === bill.ageing_bucket &&
        bill.age_days >= bucket.from_days && (!bucket.to_days || bill.age_days < bucket.to_days))));
}
function hasBillDateAgeing(ageing, asOf) {
  const ranges = [[0, 30], [30, 60], [60, 90], [90, 120], [120, 150], [150, 180], [180, 0]];
  return typeof asOf === "string" && ageing?.basis === "bill_date" && ageing.as_of_date === asOf &&
    ageing.boundary_rule === "from_inclusive_to_exclusive" && Array.isArray(ageing.buckets) &&
    ageing.buckets.length === ranges.length && ranges.every(([from, to], index) => {
      const bucket = ageing.buckets[index];
      return bucket?.from_days === from && bucket.to_days === to &&
        bucket.label === (to ? `${from}-${to}` : `${from}+`);
    });
}
export const requestOutstandingHierarchyBills = createOutstandingHierarchyBillsRequester();
export async function readOutstandingHierarchyBills(clientId, requestId) {
  const request = await readOutstanding(clientId, requestId);
  return request?.lookup?.cached_group_hierarchy_bills === true ? request : null;
}
export const readOutstanding = (clientId, requestId) =>
  readConnectorReport(clientId, requestId, "outstanding");

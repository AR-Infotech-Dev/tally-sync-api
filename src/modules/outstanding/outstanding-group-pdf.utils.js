import { buildOutstandingAmounts } from "./outstanding-pdf.utils.js";

const money = value => Number(value || 0).toLocaleString("en-IN", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const balance = (value, direction) => `${money(value)}${value && direction ? ` ${direction}` : ""}`;
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value || "")
  ? `${Number(value.slice(8))}-${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(value.slice(5, 7)) - 1]}-${value.slice(2, 4)}`
  : value || "-";

function ageingRows(ageing) {
  return (ageing?.buckets || []).map(bucket => ({ ...bucket,
    debit_display: money(bucket.total_debit_balance), credit_display: money(bucket.total_credit_balance),
    total_display: balance(bucket.total, bucket.total_direction),
  }));
}

const totalFromCents = (debit, credit) => balance(Math.abs(debit - credit) / 100,
  debit > credit ? "Dr" : debit < credit ? "Cr" : null);
function addCents(total, field, amount) {
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(total[field] + cents))
    throw Object.assign(new Error("Outstanding PDF group total exceeds the supported amount range."), { status: 502, apiCode: 2012 });
  total[field] += cents;
}
function groupLedgers(report, ledgers, hasAgeing) {
  const parents = new Map();
  report.ledgers.forEach((ledger, index) => {
    const parent = String(ledger.parent_group || ledger.group_path.at(-1) || "").trim();
    if (!parent)
      throw Object.assign(new Error("The cached ledger parent group is missing from the Outstanding report."), { status: 502, apiCode: 2012 });
    const key = parent.toLocaleLowerCase("en-IN");
    if (!parents.has(key)) parents.set(key, { parent_group: parent,
      group_path: ledger.group_path.join(" > "), ledgers: [], debit: 0, credit: 0, bill_count: 0,
      buckets: hasAgeing ? report.ageing.buckets.map(bucket => ({ ...bucket, debit: 0, credit: 0 })) : [] });
    const group = parents.get(key);
    group.ledgers.push(ledgers[index]);
    group.bill_count += ledger.bills.length;
    for (const bill of ledger.bills)
      addCents(group, bill.pending_amount_direction === "Dr" ? "debit" : "credit", bill.pending_amount);
    if (hasAgeing) for (const bucket of ledger.ageing.buckets) {
      const target = group.buckets.find(row => row.label === bucket.label);
      addCents(target, "debit", bucket.total_debit_balance);
      addCents(target, "credit", bucket.total_credit_balance);
    }
  });
  return [...parents.values()].sort((a, b) => a.parent_group.localeCompare(b.parent_group, "en-IN")).map(group => ({
    parent_group: group.parent_group, group_path: group.group_path,
    ledgers: group.ledgers, ledger_count: group.ledgers.length, bill_count: group.bill_count,
    total_display: totalFromCents(group.debit, group.credit),
    debit_display: money(group.debit / 100), credit_display: money(group.credit / 100),
    ageing_buckets: group.buckets.map(bucket => ({ label: bucket.label,
      total_display: totalFromCents(bucket.debit, bucket.credit) })),
  }));
}

// Format the same filtered, netted report returned by JSON; never fetch or age bills again.
export function buildOutstandingGroupPdfData(report) {
  const details = report.company_details || {};
  const hasAgeing = report.ageing?.basis === "bill_date";
  const address = details.address || [];
  const ledgers = report.ledgers.map(ledger => {
    const amounts = buildOutstandingAmounts(ledger.bills);
    return {
      ledger_name: ledger.ledger_name, dealer_code: ledger.dealer_code,
      group_path: ledger.group_path.join(" > "), bill_count: ledger.bill_count,
      total_opening_display: amounts.total_opening,
      total_display: balance(ledger.total, ledger.total_direction),
      ageing_buckets: hasAgeing ? ageingRows(ledger.ageing) : [],
      bills: amounts.bills.map(bill => ({ ...bill, date_display: date(bill.date),
        due_date_display: date(bill.due_date),
        ageing_cells: hasAgeing ? report.ageing.buckets.map(bucket => ({ label: bucket.label,
          total_display: bill.ageing_bucket === bucket.label ? bill.pending_amount : "-" })) : [],
      })),
    };
  });
  return {
    company: report.company, company_id: report.company_id, group: report.group,
    company_address: Array.isArray(address) ? address : [address],
    company_email: details.email || "", as_of_date: date(report.as_of_date),
    reference_filter: report.referece || "All references",
    last_synced_at: report.last_synced_at || "Not available", is_stale: Boolean(report.is_stale),
    is_syncing: report.sync_status === "syncing", bill_count: report.bill_count,
    ledger_count: report.ledger_count, has_ageing: hasAgeing, column_count: hasAgeing ? 10 : 5,
    summary_column_count: hasAgeing ? 9 : 2,
    total_debit_display: money(report.total_debit_balance),
    total_credit_display: money(report.total_credit_balance),
    total_display: balance(report.total, report.total_direction),
    ageing_buckets: hasAgeing ? ageingRows(report.ageing) : [],
    ledgers,
    parent_groups: groupLedgers(report, ledgers, hasAgeing),
  };
}

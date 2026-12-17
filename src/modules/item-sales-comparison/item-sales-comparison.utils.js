import { comparisonPeriods } from "./item-sales-comparison.periods.js";
import { isIsoDate } from "../../shared/utils/dateValidation.js";
import { buildMonthComparisons } from "./item-sales-comparison.months.js";

const key = (value) =>
  String(value || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase();
const roundQuantity = (value) => {
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
    throw comparisonError("Item sales quantity exceeds the supported range.", 502);
  return Math.round(value * 1e9) / 1e9;
};
const percent = (difference, base) =>
  base === 0 ? null : Math.round((difference / Math.abs(base)) * 10000) / 100;
export const comparisonError = (message, status = 409) =>
  Object.assign(new Error(message), { status, apiCode: 2012 });
const safeCents = (value) => {
  if (!Number.isSafeInteger(value))
    throw comparisonError("Item sales amount exceeds the supported range.", 502);
  return value;
};

// Keep Connector rows by stock name, including uncoded items. Match and group
// codes on Server without changing the raw row indexes used by monthly data.
export const comparisonMatchBy = (input) =>
  input.type === "ledger-wise" ? "stock_item" : input.match_by || "item_code";

function mergeComparisonItems(first, next) {
  const firstHasQuantity = Boolean(first.sales_quantity || first.return_quantity);
  const nextHasQuantity = Boolean(next.sales_quantity || next.return_quantity);
  const complete =
    first.quantity_complete !== false &&
    next.quantity_complete !== false &&
    (!firstHasQuantity || !nextHasQuantity || key(first.unit) === key(next.unit));
  const dealers = new Map();
  for (const dealer of [...first.dealers, ...next.dealers]) {
    const identity = JSON.stringify([key(dealer.name), key(dealer.dealer_code)]);
    const previous = dealers.get(identity);
    if (!previous) {
      dealers.set(identity, { ...dealer });
      continue;
    }
    const compatible =
      previous.quantity_complete &&
      dealer.quantity_complete &&
      Number.isFinite(previous.qty) &&
      Number.isFinite(dealer.qty) &&
      (!previous.qty || !dealer.qty || key(previous.unit) === key(dealer.unit));
    dealers.set(identity, {
      ...previous,
      qty: compatible ? roundQuantity(previous.qty + dealer.qty) : null,
      unit: compatible ? (previous.qty ? previous.unit : dealer.unit || previous.unit) : null,
      quantity_complete: compatible,
    });
  }
  return {
    ...first,
    stock_items: [...new Set([...first.stock_items, next.stock_item])],
    sales_cents: safeCents(first.sales_cents + next.sales_cents),
    return_cents: safeCents(first.return_cents + next.return_cents),
    sales_quantity: complete ? roundQuantity(first.sales_quantity + next.sales_quantity) : null,
    return_quantity: complete ? roundQuantity(first.return_quantity + next.return_quantity) : null,
    unit: complete ? (firstHasQuantity ? first.unit : next.unit || first.unit) : null,
    quantity_complete: complete,
    dealers: [...dealers.values()],
    sales_lines: [...first.sales_lines, ...next.sales_lines],
  };
}
const financialYear = (report) => {
  const from = report?.synced_from_date;
  const to = report?.synced_to_date;
  return from && to ? `${from.slice(0, 4)}-${to.slice(2, 4)}` : null;
};

function buildSummaryComparison(reports, input) {
  const matchBy = comparisonMatchBy(input);
  const basis = input.sales_basis || "gross";
  const type = input.type || "item-wise";
  const dealerCode = type === "ledger-wise" ? key(input.dealer_code) : "";
  const selectedCode = key(input.item_code);
  const selectedName = key(input.stock_item);
  const selected = Boolean(selectedCode || selectedName);
  const periods = comparisonPeriods(input);
  reports = reports.map((report) => {
    if (
      type === "ledger-wise" &&
      (report.type !== type ||
        key(report.dealer_code) !== dealerCode ||
        typeof report.ledger_name !== "string" ||
        !report.ledger_name.trim())
    )
      throw comparisonError(
        "Connector did not confirm the requested Dealer Code filter. Update Connector and retry.",
        502,
      );
    if (key(report.item_code) !== selectedCode)
      throw comparisonError(
        "Connector did not confirm the requested Item Code filter. Update Connector and retry.",
        502,
      );
    if (key(report.stock_item) !== selectedName)
      throw comparisonError(
        "Connector did not confirm the requested Stock Item Name filter. Update Connector and retry.",
        502,
      );
    return {
      ...report,
      rows:
        selected && Array.isArray(report.rows)
          ? report.rows.filter((row) =>
              selectedCode
                ? key(row.item_code) === selectedCode
                : key(row.stock_item) === selectedName,
            )
          : report.rows,
    };
  });
  const valueComparable = Boolean(
    reports[0].currency &&
    reports[1].currency &&
    key(reports[0].currency) === key(reports[1].currency),
  );
  const maps = reports.map((report, index) => {
    const expected = periods[index];
    if (
      !report.verified ||
      report.source !== "local_cache" ||
      (!selected && report.catalog_complete !== true) ||
      !Array.isArray(report.rows) ||
      !isIsoDate(report.synced_from_date, { bounded: true }) ||
      !isIsoDate(report.synced_to_date, { bounded: true }) ||
      report.from_date < report.synced_from_date ||
      report.to_date > report.synced_to_date ||
      !isIsoDate(report.from_date, { bounded: true }) ||
      !isIsoDate(report.to_date, { bounded: true }) ||
      report.from_date > report.to_date ||
      (expected.from_date !== undefined
        ? report.from_date !== expected.from_date || report.to_date !== expected.to_date
        : report.period_source !== "synced_snapshot" ||
          report.from_date !== report.synced_from_date ||
          report.to_date !== report.synced_to_date) ||
      report.match_by !== matchBy ||
      report.sales_basis !== basis
    )
      throw comparisonError(
        "Connector returned an unverified or inconsistent item sales report. Update Connector and retry.",
        502,
      );
    const rows = new Map();
    for (const row of report.rows) {
      const identity =
        type === "ledger-wise"
          ? key(row.item_code)
            ? JSON.stringify(["item_code", key(row.item_code)])
            : JSON.stringify(["stock_item", key(row.stock_item)])
          : key(row[matchBy]);
      if (
        !identity ||
        !key(row.stock_item) ||
        (row.quantity_complete !== undefined && typeof row.quantity_complete !== "boolean") ||
        (row.quantity_complete !== false &&
          !row.unit &&
          (row.sales_quantity !== 0 || row.return_quantity !== 0)) ||
        !(row.quantity_complete === false
          ? [row.sales_quantity, row.return_quantity].every(
              (value) => value === null || value === 0,
            )
          : [row.sales_quantity, row.return_quantity].every(Number.isFinite))
      )
        throw comparisonError(
          "Item sales contains a missing item identity or invalid quantity.",
          502,
        );
      if (
        row.dealers !== undefined &&
        (!Array.isArray(row.dealers) ||
          row.dealers.some(
            (dealer) =>
              !dealer ||
              typeof dealer.name !== "string" ||
              !dealer.name.trim() ||
              (dealer.dealer_code !== null && typeof dealer.dealer_code !== "string") ||
              (dealer.qty !== null && !Number.isFinite(dealer.qty)) ||
              (dealer.unit !== null && typeof dealer.unit !== "string") ||
              typeof dealer.quantity_complete !== "boolean",
          ))
      )
        throw comparisonError("Item sales contains invalid dealer identity data.", 502);
      if (
        row.sales_lines !== undefined &&
        (!Array.isArray(row.sales_lines) ||
          row.sales_lines.some(
            (line) =>
              !line ||
              typeof line.name !== "string" ||
              !line.name.trim() ||
              (line.dealer_code !== null && typeof line.dealer_code !== "string") ||
              (line.qty !== null && !Number.isFinite(line.qty)) ||
              (line.unit !== null && typeof line.unit !== "string") ||
              (line.rate !== null && typeof line.rate !== "string") ||
              !Number.isFinite(line.value) ||
              typeof line.voucher_date !== "string" ||
              (line.voucher_no !== null && typeof line.voucher_no !== "string") ||
              typeof line.quantity_complete !== "boolean",
          ))
      )
        throw comparisonError("Item sales contains invalid voucher-level dealer rows.", 502);
      if (
        type === "ledger-wise" &&
        (!Array.isArray(row.dealers) ||
          !Array.isArray(row.sales_lines) ||
          row.dealers.some(
            (dealer) =>
              key(dealer.dealer_code) !== dealerCode ||
              key(dealer.name) !== key(report.ledger_name),
          ) ||
          row.sales_lines.some(
            (line) =>
              key(line.dealer_code) !== dealerCode || key(line.name) !== key(report.ledger_name),
          ))
      )
        throw comparisonError(
          "Connector returned sales for an unexpected dealer. No comparison was generated.",
          502,
        );
      if (rows.has(identity) && type !== "ledger-wise")
        throw comparisonError(
          `Item '${row[matchBy]}' has multiple names or quantity units within ${report.company}. Use consistent Item Codes and units in Tally.`,
        );
      safeCents(row.sales_cents);
      safeCents(row.return_cents);
      rows.set(
        identity,
        type === "ledger-wise"
          ? rows.has(identity)
            ? mergeComparisonItems(rows.get(identity), row)
            : { ...row, stock_items: [row.stock_item] }
          : row,
      );
    }
    return rows;
  });
  if (selected && maps.every((rows) => rows.size === 0))
    throw comparisonError(
      `${selectedCode ? "Item Code" : "Stock Item Name"} '${(
        input.item_code ?? input.stock_item
      ).trim()}' was not found in either company.`,
      404,
    );
  const metrics = (row, report) => {
    const result = {
      financial_year: financialYear(report),
      stock_item: row?.stock_item || null,
      item_code: row?.item_code || null,
      ...(type === "ledger-wise" ? { stock_items: row?.stock_items || [] } : {}),
      dealers: row?.dealers || [],
      sales_lines: row?.sales_lines || [],
      unit: row?.quantity_complete === false ? null : row?.unit || null,
      quantity_complete: row?.quantity_complete !== false,
      has_sales: Boolean(
        row &&
        (row.quantity_complete === false ||
          row.sales_quantity ||
          row.return_quantity ||
          row.sales_cents ||
          row.return_cents),
      ),
      sales_quantity:
        row?.quantity_complete === false ? null : roundQuantity(row?.sales_quantity || 0),
      sales_amount: (row?.sales_cents || 0) / 100,
      return_quantity:
        row?.quantity_complete === false ? null : roundQuantity(row?.return_quantity || 0),
      return_amount: (row?.return_cents || 0) / 100,
      quantity:
        row?.quantity_complete === false
          ? null
          : roundQuantity(
              (row?.sales_quantity || 0) - (basis === "net" ? row?.return_quantity || 0 : 0),
            ),
      amount:
        safeCents((row?.sales_cents || 0) - (basis === "net" ? row?.return_cents || 0 : 0)) / 100,
    };
    const rate =
      result.quantity_complete && result.unit && result.quantity !== 0
        ? result.amount / result.quantity
        : null;
    return {
      ...result,
      rate:
        rate !== null && Number.isFinite(rate) && Math.abs(rate * 1e6) <= Number.MAX_SAFE_INTEGER
          ? Math.round(rate * 1e6) / 1e6
          : null,
    };
  };
  const rows = [...new Set([...maps[0].keys(), ...maps[1].keys()])].sort().map((identity) => {
    const a = maps[0].get(identity),
      b = maps[1].get(identity);
    const first = metrics(a, reports[0]),
      second = metrics(b, reports[1]);
    const sameUnit =
      first.quantity_complete &&
      second.quantity_complete &&
      (!a ||
        !b ||
        key(a.unit) === key(b.unit) ||
        (!a.unit && a.sales_quantity === 0 && a.return_quantity === 0) ||
        (!b.unit && b.sales_quantity === 0 && b.return_quantity === 0));
    const quantityDifference = sameUnit ? roundQuantity(second.quantity - first.quantity) : null;
    const amountDifference = valueComparable
      ? safeCents(Math.round(second.amount * 100) - Math.round(first.amount * 100)) / 100
      : null;
    return {
      item_code: a?.item_code || b?.item_code || null,
      stock_item: a?.stock_item || b?.stock_item,
      match_status: a && b ? "both" : a ? "only_company_a" : "only_company_b",
      company_a: first,
      company_b: second,
      quantity_comparable: sameUnit,
      amount_comparable: valueComparable,
      quantity_difference: quantityDifference,
      quantity_difference_percent: sameUnit ? percent(quantityDifference, first.quantity) : null,
      amount_difference: amountDifference,
      amount_difference_percent: valueComparable ? percent(amountDifference, first.amount) : null,
    };
  });
  const totals = reports.map((report, index) => {
    const aggregateRows = [...maps[index].values()];
    let sales = 0,
      returns = 0;
    const quantities = new Map();
    for (const row of aggregateRows) {
      sales = safeCents(sales + row.sales_cents);
      returns = safeCents(returns + row.return_cents);
      if (!row.unit || row.quantity_complete === false) continue;
      const unitKey = key(row.unit);
      const previous = quantities.get(unitKey) || { unit: row.unit, quantity: 0 };
      previous.quantity = roundQuantity(previous.quantity + metrics(row, report).quantity);
      quantities.set(unitKey, previous);
    }
    const quantityComplete = aggregateRows.every((row) => row.quantity_complete !== false);
    const quantitiesByUnit = quantityComplete ? [...quantities.values()] : [];
    const singleUnit = quantitiesByUnit.length === 1 ? quantitiesByUnit[0] : null;
    return {
      company_id: input.company_ids[index].trim(),
      sales_amount: sales / 100,
      return_amount: returns / 100,
      amount: safeCents(sales - (basis === "net" ? returns : 0)) / 100,
      quantity_complete: quantityComplete,
      quantity:
        !quantityComplete || quantitiesByUnit.length > 1 ? null : (singleUnit?.quantity ?? 0),
      unit: singleUnit?.unit || null,
      quantities: quantitiesByUnit,
    };
  });
  const warnings = [];
  if (reports.some((report) => report.dealer_details_complete !== true))
    warnings.push(
      "Some dealer names or codes are unavailable in the saved item sales. Sync these companies again with the updated Connector.",
    );
  if (!valueComparable)
    warnings.push(
      "Amounts are shown in each company's base currency. Amount differences are unavailable because a common currency could not be verified; no currency conversion is performed.",
    );
  if (
    rows.some(
      (row) =>
        row.company_a.quantity_complete &&
        row.company_b.quantity_complete &&
        !row.quantity_comparable,
    )
  )
    warnings.push(
      "Some matching items use different quantity units. Their quantity differences are unavailable; units are not converted automatically.",
    );
  if (rows.some((row) => !row.company_a.quantity_complete || !row.company_b.quantity_complete))
    warnings.push(
      "Some item quantities are unavailable because saved quantities or their units could not be combined safely. All item values remain included; unavailable quantities are not treated as zero.",
    );
  return {
    from_date:
      reports[0].from_date === reports[1].from_date && reports[0].to_date === reports[1].to_date
        ? reports[0].from_date
        : null,
    to_date:
      reports[0].from_date === reports[1].from_date && reports[0].to_date === reports[1].to_date
        ? reports[0].to_date
        : null,
    period_mode:
      input.company_periods || input.from_date !== undefined
        ? "requested_periods"
        : "synced_periods",
    match_by: type === "ledger-wise" ? "item_code_then_stock_item" : matchBy,
    type,
    dealer_code: type === "ledger-wise" ? input.dealer_code.trim() : null,
    item_code: input.item_code?.trim() || null,
    stock_item: input.stock_item?.trim() || null,
    sales_basis: basis,
    difference_direction: "company_b_minus_company_a",
    amount_basis: "inventory_line_value_excluding_separate_tax_and_invoice_charges",
    rate_basis: "amount_divided_by_quantity",
    companies: reports.map((report, index) => ({
      company_id: input.company_ids[index].trim(),
      company_name: report.company,
      ...(type === "ledger-wise"
        ? { ledger_name: report.ledger_name, dealer_code: report.dealer_code }
        : {}),
      financial_year: financialYear(report),
      currency: report.currency || null,
      source: report.source,
      from_date: report.from_date,
      to_date: report.to_date,
      synced_from_date: report.synced_from_date,
      synced_to_date: report.synced_to_date,
      last_synced_at: report.last_synced_at,
      cache_updated_at: report.cache_updated_at,
      read_started_at: report.read_started_at,
      read_completed_at: report.read_completed_at,
      ...(report.quantity_issue_count !== undefined
        ? {
            quantity_issue_count: report.quantity_issue_count,
            quantity_issue_samples: report.quantity_issue_samples || [],
          }
        : {}),
    })),
    rows,
    totals,
    total_items: rows.length,
    warnings,
    total_amount_difference: valueComparable
      ? safeCents(Math.round(totals[1].amount * 100) - Math.round(totals[0].amount * 100)) / 100
      : null,
  };
}

export function buildItemSalesComparison(reports, input) {
  const comparisonType = input.comparison_type || "year-wise";
  const summary = buildSummaryComparison(reports, input);
  if (comparisonType === "year-wise") return { ...summary, comparison_type: comparisonType };
  if (comparisonType !== "month-wise")
    throw comparisonError("Use comparison_type year-wise or month-wise.", 400);
  const months = buildMonthComparisons(reports, input, buildSummaryComparison, comparisonError);
  const warnings = [...summary.warnings];
  if (months.some((month) => !month.comparison_available))
    warnings.push(
      "Some months are outside one selected period and cannot be compared. Overall totals still use each company's full selected period.",
    );
  if (months.some((month) => month.partial_month))
    warnings.push(
      "Some monthly periods are partial. Check each company's monthly dates before comparing them.",
    );
  return { ...summary, comparison_type: comparisonType, months, warnings };
}

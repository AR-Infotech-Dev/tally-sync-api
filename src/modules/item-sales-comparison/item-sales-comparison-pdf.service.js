import Handlebars from "handlebars";
import { readFile } from "node:fs/promises";
import { renderHtmlPdf } from "../../shared/utils/htmlPdf.js";

const number = (value, decimals = 2) =>
  value === null ? "—" : Number(value).toLocaleString("en-IN", { maximumFractionDigits: decimals });
const change = (value, decimals = 2) => {
  if (value === null) return "—";
  if (Number(value) === 0) return "No change";
  return `${value < 0 ? "Decrease" : "Increase"} ${number(Math.abs(value), decimals)}`;
};
const dealersForPdf = (dealers) =>
  (dealers || []).map((dealer) => ({
    ...dealer,
    qty_label: dealer.qty === null ? "Unavailable" : number(dealer.qty, 9),
  }));
const salesLinesForPdf = (lines, dealers) => {
  if (Array.isArray(lines) && lines.length)
    return lines.map((line) => ({
      ...line,
      qty_label: line.qty === null ? "Unavailable" : number(line.qty, 9),
      rate_label: line.rate || "-",
      value_label: number(line.value),
      voucher_label: [line.voucher_date, line.voucher_no].filter(Boolean).join(" · "),
    }));
  return dealersForPdf(dealers).map((dealer) => ({
    ...dealer,
    rate_label: "-",
    value_label: "-",
    voucher_label: "",
  }));
};
const quantitiesForPdf = (total, available) => {
  if (!available || total?.quantity_complete === false || !Array.isArray(total?.quantities))
    return [{ label: "—" }];
  return total.quantities.length
    ? total.quantities.map(({ quantity, unit }) => ({ label: `${number(quantity, 9)} ${unit}` }))
    : [{ label: "0" }];
};
function comparisonSection(report, title, ledgerWise = report.type === "ledger-wise") {
  const available = report.comparison_available !== false;
  return {
    ...report,
    title,
    is_ledger_wise: ledgerWise,
    stock_item_label: report.stock_item || report.rows?.[0]?.stock_item || null,
    comparison_available: available,
    company_a_label: report.companies[0]?.financial_year || "Company A",
    company_b_label: report.companies[1]?.financial_year || "Company B",
    period_label: report.companies
      .map(
        (company, index) =>
          `${index === 0 ? "A" : "B"}: ${company.from_date ? company.from_date + " to " + company.to_date : "not covered"}`,
      )
      .join(" | "),
    rows: report.rows.map((row) => ({
      ...row,
      alternate_name:
        row.company_b.stock_item && row.company_b.stock_item !== row.stock_item
          ? row.company_b.stock_item
          : null,
      dealers_a: dealersForPdf(row.company_a.dealers),
      dealers_b: dealersForPdf(row.company_b.dealers),
      sales_lines_a: salesLinesForPdf(row.company_a.sales_lines, row.company_a.dealers),
      sales_lines_b: salesLinesForPdf(row.company_b.sales_lines, row.company_b.dealers),
      quantity_a: number(row.company_a.quantity, 9),
      quantity_b: number(row.company_b.quantity, 9),
      unit_a: row.company_a.quantity === null ? null : row.company_a.unit || row.company_b.unit,
      unit_b: row.company_b.quantity === null ? null : row.company_b.unit || row.company_a.unit,
      amount_a: number(row.company_a.amount),
      amount_b: number(row.company_b.amount),
      rate_a: number(row.company_a.rate ?? null, 6),
      rate_b: number(row.company_b.rate ?? null, 6),
      quantity_delta: change(row.quantity_difference, 9),
      amount_delta: change(row.amount_difference),
    })),
    total_a: available ? number(report.totals[0].amount) : "—",
    total_b: available ? number(report.totals[1].amount) : "—",
    total_quantities_a: quantitiesForPdf(report.totals[0], available),
    total_quantities_b: quantitiesForPdf(report.totals[1], available),
    total_delta: change(report.total_amount_difference),
  };
}
export function buildItemSalesComparisonPdfData(report) {
  const summary = comparisonSection(report, "Year-wise comparison");
  const monthly = report.comparison_type === "month-wise";
  const ledgerNames = new Map();
  if (summary.is_ledger_wise)
    for (const company of report.companies) {
      const name = company.ledger_name?.trim();
      if (name) ledgerNames.set(name.normalize("NFKC").toLowerCase(), name);
    }
  return {
    ...summary,
    company_a: report.companies[0].company_name,
    company_b: report.companies[1].company_name,
    comparison_type_label: monthly ? "Month-wise" : "Year-wise",
    scope_label: report.type === "ledger-wise" ? "Ledger-wise" : "Item-wise",
    ledger_header: [...ledgerNames.values()].join(" / "),
    is_monthly: monthly,
    sections: monthly
      ? report.months.map((month) => comparisonSection(month, month.label, summary.is_ledger_wise))
      : [summary],
  };
}
export async function generateItemSalesComparisonPdf(report) {
  const template = await readFile(
    new URL("../../templates/item-sales-comparison.hbs", import.meta.url),
    "utf8",
  );
  return renderHtmlPdf(Handlebars.compile(template)(buildItemSalesComparisonPdfData(report)), {
    landscape: true,
  });
}

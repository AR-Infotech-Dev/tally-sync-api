import Handlebars from "handlebars";
import { readFile } from "node:fs/promises";
import { renderHtmlPdf } from "../../shared/utils/htmlPdf.js";
import { normalizeLedgerPdfOptions } from "../ledgers/ledger-pdf.options.js";
const handlebars = Handlebars.create();

const amount = value =>
  Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = value =>
  value === null || value === undefined
    ? "-"
    : Number(value).toLocaleString("en-IN", { maximumFractionDigits: 6 });
const date = value =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value.split("-").reverse().join("-") : value || "-";

export function stockItemStatementPdfFilename(statement) {
  const item = String(statement.stock_item || "stock-item")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
  return `stock-item-statement-${item}-${statement.from_date}-${statement.to_date}.pdf`;
}

export function buildStockItemStatementPdfData(statement, options = {}) {
  const display = normalizeLedgerPdfOptions(options);
  const { isDetailed, showVoucherNo, showNarrations, enableStripeView } = display;
  return {
    ...statement,
    ...display,
    is_detailed: isDetailed,
    format_label: isDetailed ? "Detailed" : "Condensed",
    from_date: date(statement.from_date),
    to_date: date(statement.to_date),
    address_display: (statement.company_details?.address || []).filter(Boolean).join(", "),
    phone: statement.company_details?.phone || "",
    email: statement.company_details?.email || "",
    pincode: statement.company_details?.pincode || "",
    opening_quantity_display: `${quantity(statement.opening_quantity)} ${statement.opening_unit || ""}`.trim(),
    opening_value_display: amount(statement.opening_value),
    closing_quantity_display: `${quantity(statement.closing_quantity)} ${statement.opening_unit || ""}`.trim(),
    closing_value_display: amount(statement.closing_value),
    inward_quantity_display: `${quantity(statement.inward_quantity)} ${statement.opening_unit || ""}`.trim(),
    inward_value_display: amount(statement.inward_value),
    outward_quantity_display: `${quantity(statement.outward_quantity)} ${statement.opening_unit || ""}`.trim(),
    outward_value_display: amount(statement.outward_value),
    entries: (statement.entries || []).map((entry, index) => ({
      ...entry,
      stripe: enableStripeView && index % 2 === 1,
      date: date(entry.date),
      rate_display: entry.rate || "-",
      amount_display: amount(entry.amount),
      quantity_display: entry.quantity || "-",
      inward_quantity_display: entry.inward_quantity === null ? "" : `${quantity(entry.inward_quantity)} ${statement.opening_unit || ""}`.trim(),
      inward_value_display: entry.inward_value === null ? "" : amount(entry.inward_value),
      outward_quantity_display: entry.outward_quantity === null ? "" : `${quantity(entry.outward_quantity)} ${statement.opening_unit || ""}`.trim(),
      outward_value_display: entry.outward_value === null ? "" : amount(entry.outward_value),
      closing_quantity_display: `${quantity(entry.closing_quantity)} ${statement.opening_unit || ""}`.trim(),
      closing_value_display: amount(entry.closing_value),
      party_display: [entry.party_ledger_name, entry.dealer_code ? `(${entry.dealer_code})` : ""]
        .filter(Boolean)
        .join(" ") || "-",
      narration_display: showNarrations ? entry.narration || "" : "",
    })),
  };
}

export async function generateStockItemStatementPdf(statement, options = {}) {
  const template = await readFile(
    new URL("../../templates/stock-item-statement.hbs", import.meta.url),
    "utf8",
  );
  return renderHtmlPdf(handlebars.compile(template)(buildStockItemStatementPdfData(statement, options)), {
    landscape: true,
  });
}

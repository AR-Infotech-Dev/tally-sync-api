import { validateReportDates } from "../../shared/utils/dateValidation.js";
import { normalizeLedgerPdfOptions } from "../ledgers/ledger-pdf.options.js";

export function validateStockItemStatement(body) {
  const errors = [];
  if (!body || typeof body !== "object" || Array.isArray(body))
    return [{ field: "body", message: "A JSON object is required." }];
  for (const field of [
    "company_id",
    "item_code",
    "from_date",
    "to_date",
    ...(body.company !== undefined ? ["company"] : []),
  ]) {
    const value = body[field];
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.length > 500 ||
      /[\x00-\x1f]/.test(value)
    )
      errors.push({ field, message: `${field} must be a non-empty string.` });
  }
  errors.push(...validateReportDates(body));
  if (!errors.length && body.from_date > body.to_date)
    errors.push({ field: "to_date", message: "to_date must be on or after from_date." });
  try {
    normalizeLedgerPdfOptions(body);
  } catch (error) {
    errors.push({ field: error.field || "is_detailed", message: error.message });
  }
  return errors;
}

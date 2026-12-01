import { validateReportDates } from "../../shared/utils/dateValidation.js";
export function validateStockSummary (body) {
  const errors = [];
  if (!body || typeof body !== "object" || Array.isArray(body))
    return [{ field: "body", message: "A JSON object is required." }];
  if (typeof body.company_id !== "string" || !body.company_id.trim())
    errors.push({ field: "company_id", message: "A valid company_id is required." });
  for (const field of [
    "item_code",
    "from_date",
    "to_date",
    ...(body.company !== undefined ? ["company"] : []),
    ...(body.company_id !== undefined ? ["company_id"] : []),
    ...(body.view !== undefined ? ["view"] : []),
  ]) {
    const value = body[field];
    if ( typeof value !== "string" || !value.trim() || value.length > 500 || /[\x00-\x1f]/.test(value) )
      errors.push({ field, message: `${field} must be a non-empty string.` });
  }
  errors.push(...validateReportDates(body));
  if (!errors.length && body.from_date > body.to_date) {
    errors.push({ field: "to_date", message: "to_date must be on or after from_date." });
  }
  return errors;
}

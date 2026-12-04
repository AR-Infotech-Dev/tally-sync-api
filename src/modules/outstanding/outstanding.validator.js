import { isIsoDate } from "../../shared/utils/dateValidation.js";
import { isCompanySequence } from "../companies/company-sequence.model.js";

export function validateOutstanding (body = {}) {
  const errors = [];
  if (!body?.company_id) errors.push({ field: "company_id", message: "company_id is required." });
  if (!body?.ledger_name && !body?.dealer_code)
    errors.push({ field: "ledger_name", message: "ledger_name or dealer_code is required." });

  return errors;
}

export function validateOutstandingTotal (body = {}) {
  const errors = validateOutstanding(body);
  if (body?.to_date !== undefined && !isIsoDate(body.to_date, { bounded: true }))
    errors.push({
      field: "to_date",
      message: "Use a valid YYYY-MM-DD date between 1900 and 2099.",
    });
  return errors;
}
export function validateOutstandingByGroup (body = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    return [{ field: "body", message: "A JSON object is required." }];
  const errors = [];
  if (!isCompanySequence(body.company_id))
    errors.push({ field: "company_id", message: "A valid company_id is required." });
  if (body.group === undefined && body.group_name === undefined)
    errors.push({ field: "group", message: "group or group_name is required." });
  for (const field of ["group", "group_name"]) {
    const value = body[field];
    if (value !== undefined &&
        (typeof value !== "string" || !value.trim() || value.length > 500 || /[\x00-\x1f]/.test(value)))
      errors.push({ field, message: `${field} must be a non-empty string up to 500 characters.` });
  }
  if (typeof body.group === "string" && typeof body.group_name === "string" &&
      body.group.trim() !== body.group_name.trim())
    errors.push({ field: "group_name", message: "group and group_name must refer to the same group." });
  for (const field of ["ledger_name", "dealer_code", "from_date"])
    if (body[field] !== undefined)
      errors.push({ field, message: `Do not pass ${field}; this report returns group ledger totals as of to_date.` });
  for (const field of ["page", "page_size", "catalog_token", "cursor"])
    if (body[field] !== undefined)
      errors.push({ field, message: "Pagination is not used; the complete matching Outstanding is returned." });
  for (const field of ["referece", "reference"])
    if (body[field] !== undefined &&
        (typeof body[field] !== "string" || !body[field].trim() || body[field].length > 500 || /[\x00-\x1f]/.test(body[field])))
      errors.push({ field, message: `${field} must be a non-empty string up to 500 characters.` });
  if (typeof body.referece === "string" && typeof body.reference === "string" &&
      body.referece.trim().toLowerCase() !== body.reference.trim().toLowerCase())
    errors.push({ field: "referece", message: "referece and reference must use the same filter." });
  if (body.include_bills !== undefined && typeof body.include_bills !== "boolean")
    errors.push({ field: "include_bills", message: "include_bills must be true or false." });
  if (body.apply_ageing !== undefined && !["yes", "no"].includes(body.apply_ageing))
    errors.push({ field: "apply_ageing", message: "apply_ageing must be yes or no." });
  if (body?.to_date !== undefined && !isIsoDate(body.to_date, { bounded: true }))
    errors.push({
      field: "to_date",
      message: "Use a valid YYYY-MM-DD date between 1900 and 2099.",
    });
  return errors;
}

export function validateOutstandingHierarchyBills(body = {}) {
  const errors = validateOutstandingByGroup(body);
  if (!body || typeof body !== "object" || Array.isArray(body)) return errors;
  for (const field of ["include_bills", "include_subgroups"])
    if (body[field] !== undefined && body[field] !== true)
      errors.push({ field, message: `${field} is always true for the hierarchy bills endpoint.` });
  return errors;
}

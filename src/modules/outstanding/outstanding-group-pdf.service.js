import Handlebars from "handlebars";
import { readFile } from "node:fs/promises";
import { buildOutstandingGroupPdfData } from "./outstanding-group-pdf.utils.js";
import { renderHtmlPdf } from "../../shared/utils/htmlPdf.js";
const handlebars = Handlebars.create();

export function outstandingGroupPdfFilename(report) {
  const group = String(report.group || "group").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  return `outstanding-${group}-${report.as_of_date}.pdf`;
}

export async function renderOutstandingGroupHtml(report) {
  const template = await readFile(new URL("../../templates/outstanding-group.hbs", import.meta.url), "utf8");
  return handlebars.compile(template)(buildOutstandingGroupPdfData(report));
}

export async function generateOutstandingGroupPdf(report) {
  return renderHtmlPdf(await renderOutstandingGroupHtml(report), { landscape: true });
}

import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { buildOutstandingGroupPdfData } from "../src/modules/outstanding/outstanding-group-pdf.utils.js";
import { renderOutstandingGroupHtml, outstandingGroupPdfFilename } from "../src/modules/outstanding/outstanding-group-pdf.service.js";
import { validateOutstandingHierarchyBills } from "../src/modules/outstanding/outstanding.validator.js";
import { createOutstandingHierarchyBillsRequester } from "../src/modules/outstanding/outstanding.service.js";
import { getOutstandingByGroupPdf, getOutstandingPdf } from "../src/modules/outstanding/outstanding.controller.js";
import router from "../src/modules/outstanding/outstanding.router.js";
import { createReportHandlers } from "../src/shared/http/reportHandlers.js";
import { outstandingGroupFixture } from "./fixtures/outstanding-group.fixture.js";

test("group PDF preserves filtered pending bills, Dr/Cr balances and supplied bill-date ageing without mutation", () => {
  const report = outstandingGroupFixture();
  const before = structuredClone(report);
  const data = buildOutstandingGroupPdfData(report);
  assert.deepEqual(report, before);
  assert.equal(data.reference_filter, "PGR");
  assert.equal(data.as_of_date, "2-Dec-26");
  assert.equal(data.total_display, "19,000.00 Dr");
  assert.equal(data.total_debit_display, "19,500.00");
  assert.equal(data.total_credit_display, "500.00");
  assert.equal(data.ledgers[0].bills[2].pending_amount, "500.00 Cr");
  assert.equal(data.ledgers[0].total_display, "16,000.00 Dr");
  assert.equal(data.ledgers[0].group_path, "Karnataka Salesman > Belgavi Region > Basvaraj Kodli");
  assert.equal(data.ageing_buckets.length, 7);
  assert.equal(data.ageing_buckets[2].total_display, "11,500.00 Dr");
  assert.equal(data.ageing_buckets.at(-1).total_display, "2,000.00 Dr");
  assert.equal(data.ledgers[0].bills[0].age_days, 10);
  assert.equal(data.column_count, 10);
  assert.deepEqual(data.parent_groups.map(group => group.parent_group), ["Basvaraj Kodli", "Belgavi Region"]);
  assert.equal(data.parent_groups[0].total_display, "16,000.00 Dr");
  assert.equal(data.parent_groups[0].ageing_buckets[2].total_display, "11,500.00 Dr");
  assert.equal(data.parent_groups[1].total_display, "3,000.00 Dr");
  assert.deepEqual(data.ledgers[0].bills[0].ageing_cells.map(cell => cell.total_display),
    ["4,500.00 Dr", "-", "-", "-", "-", "-", "-"]);
});

test("PDF groups nonadjacent ledgers by immediate parent and sums Dr/Cr amounts in cents without double counting", () => {
  const report = outstandingGroupFixture();
  const ledger = (name, parent, amount, direction) => {
    const buckets = report.ageing.buckets.map((bucket,index) => ({ ...bucket,
      bill_count: index ? 0 : 1, total: index ? 0 : amount,
      total_direction: index ? null : direction,
      total_debit_balance: !index && direction === "Dr" ? amount : 0,
      total_credit_balance: !index && direction === "Cr" ? amount : 0 }));
    return { ledger_name: name, parent_group: parent, group_path: [report.group,parent],
      total: amount, total_direction: direction, bill_count: 1, ageing: { ...report.ageing, buckets },
      bills: [{ ...report.ledgers[0].bills[0], pending_amount: amount, pending_amount_direction: direction }] };
  };
  report.ledgers = [ledger("A","Area A",0.10,"Dr"), ledger("B","Area B",0.40,"Cr"),
    ledger("C","Area A",0.20,"Dr"), ledger("D","AREA A",0.30,"Cr")];
  const before = structuredClone(report);
  const data = buildOutstandingGroupPdfData(report);
  assert.deepEqual(report,before);
  assert.equal(data.parent_groups.length,2);
  const [a,b] = data.parent_groups;
  assert.deepEqual(a.ledgers.map(row => row.ledger_name),["A","C","D"]);
  assert.equal(a.bill_count,3);
  assert.equal(a.debit_display,"0.30");
  assert.equal(a.credit_display,"0.30");
  assert.equal(a.total_display,"0.00");
  assert.equal(a.ageing_buckets[0].total_display,"0.00");
  assert.equal(b.total_display,"0.40 Cr");
  assert.equal(b.ageing_buckets[0].total_display,"0.40 Cr");
});

test("landscape PDF template has seven amount columns on parent summaries, bills and subtotals", async () => {
  const html = await renderOutstandingGroupHtml(outstandingGroupFixture());
  assert.ok(html.includes("Outstanding by Parent Group"));
  assert.ok(html.includes("Parent Group: Basvaraj Kodli"));
  assert.ok(html.includes("Parent Subtotal (1 ledgers, 3 bills)"));
  for (const label of ["0-30","30-60","60-90","90-120","120-150","150-180","180+"])
    assert.ok(html.includes(`<th class="number">${label}</th>`),label);
  assert.ok(html.includes('Bill Details by Parent Group'));
  assert.ok(html.includes('Opening: 4,500.00 Dr | Due: 31-Dec-26 | Age: 10 days'));
  assert.ok(!html.includes('Ageing Summary'));
});

test("group template escapes company, ledger and bill text; no-ageing and empty reports remain readable", async () => {
  const report = outstandingGroupFixture({ ageing: false });
  report.company = '<script>alert("company")</script>';
  report.ledgers[0].ledger_name = "<Ledger & Sons>";
  report.ledgers[0].bills[0].reference = "<img src=x onerror=alert(1)>";
  report.is_stale = true; report.sync_status = "syncing";
  let html = await renderOutstandingGroupHtml(report);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;Ledger &amp; Sons&gt;'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('Bill-date Ageing'));
  assert.ok(!html.includes('Ageing Summary'));
  assert.ok(html.includes('Cached data - latest Tally changes'));
  assert.ok(html.includes('last complete saved snapshot'));
  assert.equal(buildOutstandingGroupPdfData(report).column_count, 5);
  assert.equal(buildOutstandingGroupPdfData(report).parent_groups[0].ageing_buckets.length, 0);
  const empty = { ...report, ledgers: [], ledger_count: 0, bill_count: 0, total: 0,
    total_debit_balance: 0, total_credit_balance: 0, total_direction: null, referece: null };
  html = await renderOutstandingGroupHtml(empty);
  assert.ok(html.includes('No matching pending bills as of 2-Dec-26.'));
  assert.ok(html.includes('All references'));
  assert.equal(buildOutstandingGroupPdfData(empty).total_display, '0.00');
  assert.deepEqual(buildOutstandingGroupPdfData(empty).parent_groups, []);
  assert.match(outstandingGroupPdfFilename({ group: 'A"\r\n/B', as_of_date: '2026-12-02' }), /^outstanding-A____B-2026-12-02\.pdf$/);
});

test("group PDF is a guarded POST route and preserves the single-ledger PDF route", () => {
  const route = router.stack.find(layer => layer.route?.path === "/byGroup/pdf").route;
  assert.equal(route.methods.post, true);
  assert.equal(route.stack.length, 3);
  assert.equal(route.stack.at(-1).handle, getOutstandingByGroupPdf);
  assert.equal(router.stack.find(layer => layer.route?.path === "/pdf").route.stack.at(-1).handle, getOutstandingPdf);
});

test("PDF HTTP flow reuses one cached group request and rejects invalid inputs or missing cache before rendering", async t => {
  const report = outstandingGroupFixture();
  let calls = 0, renders = 0;
  const handler = createReportHandlers({ label: "Dynamic group bills", validate: validateOutstandingHierarchyBills,
    request: createOutstandingHierarchyBillsRequester(async (_client, lookup) => {
      calls++;
      assert.equal(lookup.cached_group_hierarchy_bills, true);
      assert.equal(lookup.group_hierarchy_bills, false);
      assert.equal(lookup.reference, "PGR");
      if (lookup.company_id === "03") return { request: { status: "failed", error: "Opening bill references are missing from this cache.", tally_result: { lookup_status: 409 } } };
      return { request: { status: "succeeded", tally_result: { outstanding: report } } };
    }), resultKey: "outstanding", generatePdf: async result => {
      renders++;
      assert.equal(result, report);
      const html = await renderOutstandingGroupHtml(result);
      assert.ok(html.includes('Bill-date Ageing'));
      return Buffer.from('%PDF-fixture'); // Binary handler verified here; real browser rendering is verified separately.
    }, filename: outstandingGroupPdfFilename }).pdf;
  const app = express(); app.use(express.json(), (req,_res,next) => { req.client = { client_id: "TEST" }; next(); });
  app.post('/api/v1/outstanding/byGroup/pdf', handler);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/outstanding/byGroup/pdf`;
  const input = { company_id: "02", group: report.group, referece: "PGR", to_date: report.as_of_date, apply_ageing: "yes" };
  const send = body => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let response = await send(input);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/pdf/);
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="outstanding-Karnataka_Salesman-2026-12-02.pdf"$/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), '%PDF-fixture');
  response = await send({ ...input, apply_ageing: true });
  assert.equal(response.status, 400);
  response = await send({ ...input, company_id: "03" });
  assert.equal(response.status, 409);
  assert.match((await response.json()).message, /Opening bill references/);
  assert.equal(calls, 2); assert.equal(renders, 1);
});

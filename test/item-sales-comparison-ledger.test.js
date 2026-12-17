import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import express from "express";
import Handlebars from "handlebars";
import { validateItemSalesComparison } from "../src/modules/item-sales-comparison/item-sales-comparison.validator.js";
import { buildItemSalesComparison } from "../src/modules/item-sales-comparison/item-sales-comparison.utils.js";
import { createItemSalesComparisonRequester } from "../src/modules/item-sales-comparison/item-sales-comparison.service.js";
import { buildItemSalesComparisonPdfData } from "../src/modules/item-sales-comparison/item-sales-comparison-pdf.service.js";
import { createReportHandlers } from "../src/shared/http/reportHandlers.js";
import { errorHandler } from "../src/middlewares/errorHandler.js";

const input = {
  company_ids: ["02", "11"],
  type: "ledger-wise",
  dealer_code: " AG001 ",
  match_by: "item_code",
  sales_basis: "gross",
};
const item = (code, amount) => ({
  stock_item: `Product ${code}`,
  item_code: code,
  unit: "Nos",
  sales_quantity: amount / 10000,
  sales_cents: amount,
  return_quantity: 0,
  return_cents: 0,
  dealers: [],
  sales_lines: [],
});
function report(id, rows, extra = {}) {
  const year = id === "02" ? 2025 : 2026;
  return {
    company_id: id,
    company_guid: "private-" + id,
    company: "MH " + year,
    from_date: `${year}-04-01`,
    to_date: `${year + 1}-03-31`,
    synced_from_date: `${year}-04-01`,
    synced_to_date: `${year + 1}-03-31`,
    verified: true,
    source: "local_cache",
    catalog_complete: true,
    period_source: "synced_snapshot",
    currency: "INR",
    type: "ledger-wise",
    dealer_code: "AG001",
    ledger_name: "Dealer " + year,
    dealer_details_complete: true,
    match_by: "item_code",
    sales_basis: "gross",
    rows,
    ...extra,
  };
}
const reports = () => [
  report("02", [item("A1", 20000), item("B1", 30000)]),
  report("11", [item("A1", 40000)]),
];

test("type defaults to item-wise; ledger-wise requires one valid dealer selector", () => {
  assert.deepEqual(validateItemSalesComparison(input), []);
  assert.deepEqual(validateItemSalesComparison({ ...input, item_code: "A1" }), []);
  assert.deepEqual(
    validateItemSalesComparison({
      ...input,
      stock_item: "Product A1",
      comparison_type: "month-wise",
    }),
    [],
  );
  const original = {
    company_ids: ["02", "11"],
    item_code: "AG001",
    match_by: "item_code",
    sales_basis: "gross",
  };
  assert.deepEqual(validateItemSalesComparison(original), []);
  assert.deepEqual(validateItemSalesComparison({ ...original, type: "item-wise" }), []);
  for (const value of [undefined, "", " ", 1, null, [], "a\nb", "x".repeat(501)])
    assert.ok(
      validateItemSalesComparison({ ...input, dealer_code: value }).some(
        (error) => error.field === "dealer_code",
      ),
    );
  for (const type of ["other", null, "", 1, {}])
    assert.ok(
      validateItemSalesComparison({ ...input, type }).some((error) => error.field === "type"),
    );
  assert.ok(
    validateItemSalesComparison({ ...original, dealer_code: "AG001" }).some(
      (error) => error.field === "dealer_code",
    ),
  );
});

test("ledger comparison retains per-company ledger names, separate FYs and all or selected item totals", () => {
  const result = buildItemSalesComparison(reports(), input);
  assert.equal(result.type, "ledger-wise");
  assert.equal(result.dealer_code, "AG001");
  assert.equal(result.companies[0].ledger_name, "Dealer 2025");
  assert.equal(result.companies[1].ledger_name, "Dealer 2026");
  assert.equal(result.companies[0].from_date, "2025-04-01");
  assert.equal(result.companies[1].from_date, "2026-04-01");
  assert.deepEqual(
    result.totals.map((row) => row.amount),
    [500, 400],
  );
  assert.equal(result.rows.find((row) => row.item_code === "B1").company_b.amount, 0);
  const selected = buildItemSalesComparison(
    reports().map((report) => ({ ...report, item_code: "A1" })),
    { ...input, item_code: "A1" },
  );
  assert.equal(selected.rows.length, 1);
  assert.deepEqual(
    selected.totals.map((row) => row.amount),
    [200, 400],
  );
  const empty = buildItemSalesComparison(
    reports().map((report) => ({ ...report, rows: [] })),
    input,
  );
  assert.equal(empty.total_items, 0);
  assert.deepEqual(
    empty.totals.map((row) => row.amount),
    [0, 0],
  );
});

test("older Connector or a different dealer response cannot silently produce company-wide totals", () => {
  for (const extra of [
    { type: undefined },
    { type: "item-wise" },
    { dealer_code: null },
    { dealer_code: "OTHER" },
    { ledger_name: null },
  ])
    assert.throws(
      () => buildItemSalesComparison([report("02", [], extra), reports()[1]], input),
      (error) => error.status === 502 && /Dealer Code/.test(error.message),
    );
  for (const field of ["dealers", "sales_lines"]) {
    const wrong = item("A1", 10000);
    wrong[field] = [
      field === "dealers"
        ? {
            name: "Other Dealer",
            dealer_code: "OTHER",
            qty: 1,
            unit: "Nos",
            quantity_complete: true,
          }
        : {
            name: "Other Dealer",
            dealer_code: "OTHER",
            qty: 1,
            unit: "Nos",
            quantity_complete: true,
            rate: null,
            value: 100,
            voucher_date: "2025-04-01",
            voucher_no: "1",
          },
    ];
    assert.throws(
      () => buildItemSalesComparison([report("02", [wrong]), reports()[1]], input),
      /unexpected dealer/,
    );
  }
});

test("both authorized companies receive type and trimmed dealer and optional item filters", async () => {
  const calls = [];
  const request = createItemSalesComparisonRequester({
    resolveCompany: async (client, lookup) => {
      calls.push(`auth:${client}:${lookup.company_id}`);
      return { company_id: lookup.company_id, company_guid: "private-" + lookup.company_id };
    },
    requestReport: async (client, lookup, transaction) => {
      calls.push(lookup);
      assert.equal(client, "CLIENT_A");
      assert.equal(transaction, "item_sales");
      assert.equal(lookup.type, "ledger-wise");
      assert.equal(lookup.dealer_code, "AG001");
      return {
        requestId: lookup.company_id,
        request: {
          status: "succeeded",
          tally_result: {
            item_sales: report(lookup.company_id, [item("A1", 20000)], {
              item_code: lookup.item_code || null,
            }),
          },
        },
      };
    },
  });
  for (const selection of [{}, { item_code: " A1 " }]) {
    calls.length = 0;
    await request("CLIENT_A", { ...input, ...selection });
    assert.deepEqual(calls.slice(0, 2), ["auth:CLIENT_A:02", "auth:CLIENT_A:11"]);
    assert.deepEqual(
      calls.slice(2).map((lookup) => lookup.item_code),
      selection.item_code ? ["A1", "A1"] : [undefined, undefined],
    );
  }
});

test("monthly ledger comparison aligns split FYs and PDF shows dealer and each company's ledger", async () => {
  const monthly = reports().map((report) => ({
    ...report,
    comparison_type: "month-wise",
    monthly_data_version: 4,
    monthly_data: report.rows.map((row, index) => [
      report.from_date.slice(0, 7),
      index,
      row.sales_quantity,
      row.sales_cents,
      0,
      0,
      row.unit,
      true,
      [],
      [],
    ]),
  }));
  const result = buildItemSalesComparison(monthly, { ...input, comparison_type: "month-wise" });
  assert.equal(result.months.length, 12);
  assert.deepEqual(
    result.months[0].totals.map((row) => row.amount),
    [500, 400],
  );
  assert.equal(result.months[0].dealer_code, "AG001");
  assert.deepEqual(
    result.months[1].totals.map((row) => row.amount),
    [0, 0],
  );
  const template = await readFile(
    new URL("../src/templates/item-sales-comparison.hbs", import.meta.url),
    "utf8",
  );
  const html = Handlebars.compile(template)(buildItemSalesComparisonPdfData(result));
  assert.match(html, /Ledger-wise/);
  assert.match(html, /Dealer Code: AG001/);
  assert.match(html, /Ledger: Dealer 2025/);
  assert.match(html, /Ledger: Dealer 2026/);
});

test("HTTP endpoint returns dealer comparison and rejects missing dealer before requesting reports", async (t) => {
  let requests = 0;
  const handlers = createReportHandlers({
    label: "Item Sales Comparison",
    validate: validateItemSalesComparison,
    resultKey: "comparison",
    request: async (_client, body) => {
      requests++;
      return {
        request: {
          status: "succeeded",
          tally_result: { comparison: buildItemSalesComparison(reports(), body) },
        },
      };
    },
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.client = { client_id: "CLIENT_A" };
    next();
  });
  app.post("/api/v1/item-sales-comparison/", handlers.json);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const post = (body) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/v1/item-sales-comparison/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const response = await post(input);
  assert.equal(response.status, 200);
  const json = await response.json();
  assert.equal(json.data.type, "ledger-wise");
  assert.equal(json.data.total_items, 2);
  const invalid = await post({ ...input, dealer_code: undefined });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).errors[0].field, "dealer_code");
  assert.equal(requests, 1);
});

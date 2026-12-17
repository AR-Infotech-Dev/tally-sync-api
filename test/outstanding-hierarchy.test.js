import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { validateOutstandingHierarchyBills } from "../src/modules/outstanding/outstanding.validator.js";
import { createOutstandingHierarchyBillsRequester } from "../src/modules/outstanding/outstanding.service.js";
import { getOutstandingHierarchyBills, getOutstandingHierarchyBillsStatus } from "../src/modules/outstanding/outstanding.controller.js";
import router from "../src/modules/outstanding/outstanding.router.js";
import { connectorJobNeedsTally } from "../src/modules/connector-jobs/connector-job.registry.js";
import { createReportHandlers } from "../src/shared/http/reportHandlers.js";

const input = { company_id: "02", group: "Karnatak Salesman", referece: "PGR", to_date: "2026-12-02" };
const report = { company_id: "02", group: input.group, source: "local_sqlite", bills_complete: true,
  includes_subgroups: true, ledgers: [{ ledger_name: "Party", group_path: [input.group, "Region", "Salesman"],
    bills: [{ reference: "Tax890 ~ PGR", pending_amount: 70, pending_amount_direction: "Dr" }] }],
  referece: "PGR", totals_scope: "matching_bills" };
const done = value => ({ request: { status: "succeeded", tally_result: { outstanding: value } } });

test("hierarchy bills accept referece and reference aliases and reject pagination and invalid filters", () => {
  assert.deepEqual(validateOutstandingHierarchyBills(input), []);
  assert.deepEqual(validateOutstandingHierarchyBills({ ...input, reference: "pgr" }), []);
  for (const body of [null, [], {}, { ...input, page: "1" }, { ...input, page: 0 },
    { ...input, page: 2 }, { ...input, page_size: 51 }, { ...input, page_size: 0 },
    { ...input, page_size: 1.5 }, { ...input, catalog_token: "foreign" },
    { ...input, include_subgroups: false }, { ...input, include_bills: false },
    { ...input, to_date: "2026-02-30" }, { ...input, dealer_code: "X" }])
    assert.ok(validateOutstandingHierarchyBills(body).length, JSON.stringify(body));
  for (const referece of [null, [], 1, "", " ", "x\ny", "x".repeat(501)])
    assert.ok(validateOutstandingHierarchyBills({ ...input, referece }).some(error => error.field === "referece"));
  assert.ok(validateOutstandingHierarchyBills({ ...input, reference: "FCO" }).some(error => error.field === "referece"));
});

test("hierarchy requester requires cached bill scope and rejects live, wrong-company or incomplete replies", async () => {
  const stop = () => false;
  const request = createOutstandingHierarchyBillsRequester(async (clientId, lookup, type, shouldStop, options) => {
    assert.equal(clientId, "CLIENT_A");
    assert.equal(lookup.group_hierarchy_bills, false);
    assert.equal(lookup.cached_group_hierarchy_bills, true);
    assert.equal(lookup.include_subgroups, true);
    assert.equal(lookup.include_bills, true);
    assert.equal(lookup.apply_ageing, "no");
    assert.equal(lookup.reference, "PGR");
    assert.equal(Object.hasOwn(lookup, "page"), false);
    assert.equal(Object.hasOwn(lookup, "page_size"), false);
    assert.equal(options.timeoutEnv, "OUTSTANDING_RESPONSE_TIMEOUT_MS");
    assert.equal(type, "outstanding");
    assert.equal(shouldStop, stop);
    return done(report);
  });
  assert.equal((await request("CLIENT_A", input, stop)).request.tally_result.outstanding, report);
  for (const value of [{ ...report, source: "tally_live" }, { ...report, company_id: "03" },
    { ...report, includes_subgroups: false }, { ...report, bills_complete: false },
    { ...report, ledgers: [{ bills: [] }] }, { ...report, pagination: { page: 1 } },
    { ...report, referece: null }])
    await assert.rejects(createOutstandingHierarchyBillsRequester(async () => done(value))("CLIENT_A", input), { status: 409 });
});

test("optional ageing accepts only yes/no and requires an ageing-capable Connector reply", async () => {
  for (const apply_ageing of ["yes", "no"])
    assert.deepEqual(validateOutstandingHierarchyBills({ ...input, apply_ageing }), []);
  for (const apply_ageing of [true, false, null, 1, "YES", "", [], {}])
    assert.ok(validateOutstandingHierarchyBills({ ...input, apply_ageing }).some(error => error.field === "apply_ageing"));
  const agedInput = { ...input, apply_ageing: "yes" };
  await assert.rejects(createOutstandingHierarchyBillsRequester(async () => done(report))("CLIENT_A", agedInput),
    error => error.status === 409 && /bill-date ageing/.test(error.message));
  const ageing = { basis: "bill_date", as_of_date: input.to_date, boundary_rule: "from_inclusive_to_exclusive",
    buckets: [[0,30],[30,60],[60,90],[90,120],[120,150],[150,180],[180,0]].map(([from_days,to_days]) =>
      ({ from_days, to_days, label: to_days ? `${from_days}-${to_days}` : `${from_days}+` })) };
  const aged = { ...report, as_of_date: input.to_date, ageing,
    ledgers: report.ledgers.map(ledger => ({ ...ledger, ageing,
      bills: ledger.bills.map(bill => ({ ...bill, age_days: 30, ageing_bucket: "30-60" })) })) };
  const request = createOutstandingHierarchyBillsRequester(async (_client, lookup) => {
    assert.equal(lookup.apply_ageing, "yes");
    return done(aged);
  });
  assert.equal((await request("CLIENT_A", agedInput)).request.tally_result.outstanding, aged);
  for (const broken of [{ ...aged, ageing: { ...ageing, basis: "due_date" } },
    { ...aged, ageing: { ...ageing, buckets: [] } },
    { ...aged, ledgers: [{ ...aged.ledgers[0], ageing: undefined }] },
    { ...aged, ledgers: [{ ...aged.ledgers[0], bills: [{ age_days: 30, ageing_bucket: "0-30" }] }] }])
    await assert.rejects(createOutstandingHierarchyBillsRequester(async () => done(broken))("CLIENT_A", agedInput), { status: 409 });
});

test("hierarchy Outstanding never requires a live Tally preflight", () => {
  const job = { transaction_type: "outstanding", lookup: { cached_group_hierarchy_bills: true } };
  assert.equal(connectorJobNeedsTally(job), false);
  assert.equal(connectorJobNeedsTally(job, { syncing: true }), false); // Foreground job validates live itself.
  assert.equal(connectorJobNeedsTally({ transaction_type: "outstanding", lookup: { group_only: true } }), false);
  const post = router.stack.find(layer => layer.route?.path === "/byGroup").route;
  assert.equal(post.methods.post, true);
  assert.equal(post.stack.length, 3);
  assert.equal(post.stack.at(-1).handle, getOutstandingHierarchyBills);
  const status = router.stack.find(layer => layer.route?.path === "/byGroup/:requestId/status").route;
  assert.equal(status.methods.get, true);
  assert.equal(status.stack.length, 2);
  assert.equal(status.stack.at(-1).handle, getOutstandingHierarchyBillsStatus);
});

test("JSON report preserves ledger hierarchy and pending bills with the standard response envelope", async t => {
  let calls = 0;
  const handler = createReportHandlers({ label: "Dynamic group bills", validate: validateOutstandingHierarchyBills,
    resultKey: "outstanding", request: createOutstandingHierarchyBillsRequester(async client => {
      calls++;
      assert.equal(client, "CLIENT_A");
      return done(report);
    }) }).json;
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.client = { client_id: "CLIENT_A" }; next(); });
  app.post("/api/v1/outstanding/byGroup", handler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/outstanding/byGroup`;
  const send = body => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let response = await send(input);
  assert.equal(response.status, 200);
  const json = await response.json();
  assert.equal(json.success, true);
  assert.deepEqual(json.data.ledgers[0].group_path, [input.group, "Region", "Salesman"]);
  assert.equal(json.data.ledgers[0].bills[0].pending_amount, 70);
  response = await send({ ...input, page: 2 });
  assert.equal(response.status, 400);
  response = await send({ ...input, apply_ageing: true });
  assert.equal(response.status, 400);
  assert.ok((await response.json()).errors.some(error => error.field === "apply_ageing"));
  assert.equal(calls, 1);
});

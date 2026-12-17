import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { validateOutstandingByGroup } from "../src/modules/outstanding/outstanding.validator.js";
import { createOutstandingByGroupRequester } from "../src/modules/outstanding/outstanding.service.js";
import { createReportHandlers } from "../src/shared/http/reportHandlers.js";
import { getOutstandingByGroup } from "../src/modules/outstanding/outstanding.controller.js";
import router from "../src/modules/outstanding/outstanding.router.js";
import { getConnectorJobType } from "../src/modules/connector-jobs/connector-job.registry.js";
const input = { company_id: "02", group: "Sundry Debtors", to_date: "2026-10-31" };
const report = { company_id: "02", group: "Sundry Debtors", ledgers: [], includes_subgroups: true,
  total: 0, source: "local_sqlite", referece: null, bills_complete: true, totals_scope: "matching_bills" };
const completed = value => ({ request: { status: "succeeded", tally_result: { outstanding: value } } });

test("group outstanding validates selectors, public company ID, aliases and calendar date", () => {
  assert.deepEqual(validateOutstandingByGroup(input), []);
  assert.deepEqual(validateOutstandingByGroup({ ...input, include_bills: true }), []);
  assert.deepEqual(validateOutstandingByGroup({ ...input, include_bills: false }), []);
  assert.deepEqual(validateOutstandingByGroup({ company_id: "02", group_name: "Creditors" }), []);
  assert.deepEqual(validateOutstandingByGroup({ ...input, group_name: input.group }), []);
  for (const body of [null, [], "bad", {}, { ...input, company_id: "native-guid" },
    { ...input, group_name: "Other" }, { ...input, dealer_code: "D001" },
    { ...input, ledger_name: "Party" }, { ...input, from_date: "2026-04-01" },
    { ...input, to_date: "2026-02-30" }])
    assert.ok(validateOutstandingByGroup(body).length, JSON.stringify(body));
  for (const group of [null, 12, {}, [], "", " ", "a\nb", "x".repeat(501)])
    assert.ok(validateOutstandingByGroup({ ...input, group }).some(error => error.field === "group"));
  for (const include_bills of ["yes", "true", null, 1, []])
    assert.ok(validateOutstandingByGroup({ ...input, include_bills }).some(error => error.field === "include_bills"));
});

test("group request uses cache-only hierarchy Outstanding with canonical group and safe internal flags", async () => {
  const stop = () => false;
  const request = createOutstandingByGroupRequester(async (client, lookup, type, shouldStop) => {
    assert.equal(client, "CLIENT_A");
    assert.equal(type, "outstanding");
    assert.equal(lookup.group, "Sundry Debtors");
    assert.equal(lookup.company_id, "02");
    assert.equal(lookup.total_only, false);
    assert.equal(lookup.group_hierarchy_bills, false);
    assert.equal(lookup.cached_group_hierarchy_bills, true);
    assert.equal(lookup.group_only, true);
    assert.equal(shouldStop, stop);
    return completed(report);
  });
  assert.equal((await request("CLIENT_A", { company_id: "02", group_name: " Sundry Debtors ",
    total_only: false, group_only: false }, stop)).request.tally_result.outstanding, report);
  assert.equal(getConnectorJobType("outstanding").requireTally, false);
  const route = router.stack.find(layer => layer.route?.path === "/byGroup").route;
  assert.equal(route.methods.post, true);
  assert.equal(route.stack.at(-1).handle, getOutstandingByGroup);
  assert.equal(route.stack.length, 3); // Existing API-key and connected-Connector guards retained.
});

test("legacy single-ledger responses cannot be returned as group outstanding", async () => {
  for (const value of [{ ledger_name: "Party", total: 50 }, { group: "Wrong", ledgers: [] },
    { group: input.group, bills: [] }]) {
    const request = createOutstandingByGroupRequester(async () => completed(value));
    await assert.rejects(request("CLIENT_A", input), { status: 409 });
  }
  const failed = { request: { status: "failed", error: "No saved group" } };
  assert.equal(await createOutstandingByGroupRequester(async () => failed)("CLIENT_A", input), failed);
});

test("requested bills must be present on every ledger; totals-only Connector cannot silently succeed", async () => {
  const billReport = { ...report, bills_complete: true, ledgers: [{ ledger_name: "Party", group_path: [report.group],
    bills: [{ reference: "INV-1", pending_amount: 25, pending_amount_direction: "Dr" }] }] };
  const request = createOutstandingByGroupRequester(async (_client, lookup) => {
    assert.equal(lookup.include_bills, true);
    return completed(billReport);
  });
  assert.equal((await request("CLIENT_A", { ...input, include_bills: true })).request.tally_result.outstanding,
    billReport);
  for (const old of [{ ...report, bills_complete: undefined }, { ...billReport, bills_complete: false },
    { ...billReport, ledgers: [{ ledger_name: "Missing bills" }] }])
    await assert.rejects(createOutstandingByGroupRequester(async () => completed(old))(
      "CLIENT_A", { ...input, include_bills: true }), { status: 409 });
});

test("group JSON handler returns standard success and rejects invalid requests before queuing", async t => {
  let calls = 0;
  const handler = createReportHandlers({ label: "Outstanding by group",
    validate: validateOutstandingByGroup, resultKey: "outstanding",
    request: createOutstandingByGroupRequester(async (client, lookup) => {
      calls++;
      assert.equal(client, "CLIENT_A");
      assert.equal(lookup.group, input.group);
      return completed(report);
    }),
  }).json;
  const app = express();
  app.use(express.json(), (req, _res, next) => { req.client = { client_id: "CLIENT_A" }; next(); });
  app.post("/api/v1/outstanding/byGroup", handler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/outstanding/byGroup`;
  let response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.success, true);
  assert.deepEqual(result.data, report);
  response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ company_id: "02" }) });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).errors[0].field, "group");
  assert.equal(calls, 1);
});

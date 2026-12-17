import test from "node:test";
import assert from "node:assert/strict";
import { createSalesPdfByNumberRequester } from "../src/modules/sales/sales-pdf.service.js";
const target = {
  company_id: "01",
  company_guid: "private-guid",
  tally_guid: "native-guid",
  company: "Demo",
};
test("ready Sales PDF by number downloads without live company or Tally validation", async () => {
  const pdf = { status: "ready", pdf: Buffer.from("%PDF-fixture") };
  const request = createSalesPdfByNumberRequester({
    resolve: async (client, reference, options) => {
      assert.equal(client, "CLIENT_A");
      assert.equal(reference.company_id, "01");
      assert.equal(options.requireLive, false);
      return target;
    },
    read: async (client) => {
      assert.equal(client, "CLIENT_A");
      return pdf;
    },
    available: async () => assert.fail("Tally check must not run"),
    queue: async () => assert.fail("No new export"),
  });
  assert.equal((await request("CLIENT_A", "01", "INV-1", { partyLedger: "Party" })).pdf, pdf);
});
test("uncached PDF still requires live Tally before export", async () => {
  const calls = [];
  const request = createSalesPdfByNumberRequester({
    resolve: async (_client, _reference, options) => {
      calls.push(options.requireLive);
      return target;
    },
    read: async () => null,
    available: async () => {
      throw Object.assign(new Error("Tally is not connected"), { code: "TALLY_NOT_CONNECTED" });
    },
    queue: async () => assert.fail("Must not export while offline"),
  });
  await assert.rejects(request("CLIENT_A", "01", "INV-1", { partyLedger: "Party" }), {
    code: "TALLY_NOT_CONNECTED",
  });
  assert.deepEqual(calls, [false, true]);
});
test("cached PDF access cannot bypass company ownership", async () => {
  const request = createSalesPdfByNumberRequester({
    resolve: async () => {
      throw Object.assign(new Error("not owned"), { code: "COMPANY_NOT_FOUND" });
    },
    read: async () => assert.fail("No foreign cache access"),
  });
  await assert.rejects(request("OTHER", "01", "INV-1", { partyLedger: "Party" }), {
    code: "COMPANY_NOT_FOUND",
  });
});

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { validateSalesVoucherRequest } from "../../src/modules/sales/sales.validator.js";
import { validateReceiptVoucherRequest } from "../../src/modules/receipts/receipt.validator.js";
import { validatePurchaseRequest } from "../../src/modules/purchases/purchase.validator.js";
import { validateLedgerStatement } from "../../src/modules/ledgers/ledger.validator.js";
import { validateLedgerCreate } from "../../src/modules/ledgers/ledger-create.validator.js";

const docs = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const yaml = require(require.resolve("js-yaml", { paths: [resolve(docs, "../../../Connector")] }));
const source = yaml.load(await readFile(join(docs, "tally-sync-api.openapi.yaml"), "utf8"));
const out = join(docs, "sahyadri-agrovet");
const work = resolve(docs, "../../.codex-tmp/sahyadri-docs");
await mkdir(work, { recursive: true });
await mkdir(join(out, "examples"), { recursive: true });
const clone = (value) => structuredClone(value);
const destination = { company_id: "01" };
const example = (summary, value) => ({ summary, value });
const samples = {
  sales: {
    by_codes: example("Code based sales with names and calculated fields omitted", {
      idempotency_key: "SA-SALES-20261123-001",
      destination,
      sales: {
        date: "2026-11-23",
        party: { dealer_code: "SA-D001" },
        sales_ledger: "Sales",
        items: [{ item_code: "000123", quantity: 10, unit: "Nos", rate: 500 }],
      },
    }),
    by_names: example("Name based sales without dealer_code or item_code", {
      idempotency_key: "SA-SALES-20261123-002",
      destination,
      sales: {
        date: "2026-11-23",
        voucher_type: "Sales",
        voucher_number: "SA-INV-002",
        party: { ledger_name: "Sample Agro Dealer" },
        items: [
          {
            stock_item: "Sample Agro Product",
            quantity: 10,
            unit: "Nos",
            rate: 500,
            amount: 5000,
            sales_ledger: "Sales",
          },
        ],
        total_amount: 5000,
      },
    }),
  },
  receipt: {
    on_account: example("Dealer code receipt without ledger_name or bill references", {
      idempotency_key: "SA-REC-20261123-001",
      destination,
      receipt: {
        date: "2026-11-23",
        party: { dealer_code: "SA-D001" },
        payment: { ledger_name: "Cash" },
        amount: 5000,
      },
    }),
    against_bill: example("Name based receipt against an existing sales bill", {
      idempotency_key: "SA-REC-20261123-002",
      destination,
      receipt: {
        date: "2026-11-23",
        voucher_type: "Receipt",
        voucher_number: "SA-REC-002",
        party: { ledger_name: "Sample Agro Dealer" },
        payment: { ledger_name: "Sample Bank" },
        amount: 5000,
        bill_reference: "SA-INV-002",
        bill_type: "Agst Ref",
      },
    }),
  },
  payment: {
    on_account: example("Dealer code payment without party ledger_name or bill references", {
      idempotency_key: "SA-PAY-20261123-001",
      destination,
      payment: {
        date: "2026-11-23",
        party: { dealer_code: "SA-S001" },
        payment: { ledger_name: "Cash" },
        amount: 2500,
      },
    }),
    against_bill: example("Name based payment against an existing supplier bill", {
      idempotency_key: "SA-PAY-20261123-002",
      destination,
      payment: {
        date: "2026-11-23",
        voucher_type: "Payment",
        voucher_number: "SA-PAY-002",
        party: { ledger_name: "Sample Agro Supplier" },
        payment: { ledger_name: "Sample Bank" },
        amount: 2500,
        bill_reference: "SUP-INV-015",
        bill_type: "Agst Ref",
      },
    }),
  },
  statement: {
    by_code: example("Statement by dealer_code with ledger_name omitted", {
      company_id: "01",
      dealer_code: "SA-D001",
      from_date: "2026-11-01",
      to_date: "2026-11-23",
    }),
    by_name: example("Statement by ledger_name with dealer_code omitted", {
      company_id: "01",
      ledger_name: "Sample Agro Dealer",
      from_date: "2026-11-01",
      to_date: "2026-11-23",
    }),
  },
  ledger: {
    minimal: example("Minimum ledger creation with all optional details omitted", {
      idempotency_key: "SA-LEDGER-20261123-001",
      destination,
      ledger: { name: "Sample Agro Dealer", parent: "Sundry Debtors" },
    }),
    with_details: example("Ledger creation with dealer code and optional details", {
      idempotency_key: "SA-LEDGER-20261123-002",
      destination,
      ledger: {
        name: "Sample Agro Dealer Two",
        parent: "Sundry Debtors",
        dealer_code: "SA-D002",
        bill_wise: true,
        alias: "SAMPLE-DEALER-TWO",
        description: "Illustrative dealer master",
        credit_details: {
          default_credit_period_days: 30,
          check_credit_days_during_voucher_entry: true,
        },
        mailing_details: {
          name: "Sample Agro Dealer Two",
          address: ["Sample Road", "Pune"],
          state: "Maharashtra",
          country: "India",
          pincode: "411001",
        },
        tax_details: { registration_type: "Unregistered/Consumer" },
        bank_details: {
          account_holder_name: "Sample Agro Dealer Two",
          bank_name: "Sample Bank",
          branch: "Pune",
          account_number: "00123456789",
        },
        opening_balance: { amount: 0, type: "Dr" },
      },
    }),
  },
};
const validators = {
  sales: validateSalesVoucherRequest,
  receipt: validateReceiptVoucherRequest,
  payment: (body) => validatePurchaseRequest(body, "payment_voucher"),
  statement: validateLedgerStatement,
  ledger: validateLedgerCreate,
};
for (const [group, entries] of Object.entries(samples))
  for (const [name, { value }] of Object.entries(entries)) {
    assert.deepEqual(
      validators[group](value),
      [],
      `${group}/${name} must pass the current Server validator`,
    );
    await writeFile(
      join(out, "examples", `${group}-${name}.json`),
      JSON.stringify(value, null, 2) + "\n",
    );
  }

const selected = [
  ["/api/v1/sales/push", "post", "sales"],
  ["/api/v1/sales/{requestId}", "get"],
  ["/api/v1/receipts/push", "post", "receipt"],
  ["/api/v1/receipts/{requestId}", "get"],
  ["/api/v1/payments/push", "post", "payment"],
  ["/api/v1/payments/{requestId}", "get"],
  ["/api/v1/ledgers/statement", "post", "statement"],
  ["/api/v1/ledgers/{requestId}/status", "get"],
  ["/api/v1/ledgers/create", "post", "ledger"],
  ["/api/v1/ledgers/create/{requestId}/status", "get"],
];
const spec = {
  ...clone(source),
  info: {
    title: "Sahyadri Agrovet Tally API Documentation",
    version: "1.0.0",
    description:
      "Sahyadri Agrovet integration guide covering Sales, Receipt, Payment, Ledger Statement and Ledger creation only, with their saved status endpoints. Includes name based and code based requests, omitted fields, optional details and retry behavior. Examples are illustrative and must be replaced with actual registered company IDs and Tally masters.",
  },
  paths: {},
};
for (const [path, method, group] of selected) {
  const op = clone(source.paths[path][method]);
  spec.paths[path] = { [method]: op };
  if (group) {
    const media = op.requestBody.content["application/json"];
    delete media.example;
    media.examples = samples[group];
  }
}
const schemas = spec.components.schemas;
schemas.PartyLedger.anyOf = [{ required: ["dealer_code"] }, { required: ["ledger_name"] }];
schemas.PartyLedger.description =
  "Identify an existing party by dealer_code or exact ledger_name. With a valid synced dealer_code, omit ledger_name. Code lookup needs the selected company's synced ledger catalogue. Duplicate code matches fail. For predictable integration, use one identity form per request.";
schemas.PartyLedger.properties.dealer_code.description =
  "String code mapped from the Tally ledger Narration in this integration. It is not the ledger MasterID, alias or GSTIN. Use a code present in the selected company's synced cache.";
delete schemas.PartyLedger.properties.group;
for (const name of ["SalesVoucherPush", "ReceiptVoucherPush", "PaymentVoucherPush"])
  schemas[name].properties.idempotency_key.description =
    "Optional, at most 200 characters; recommended for all create calls. Reuse only for retries of the same operation. Voucher requests do not compare changed payloads on a repeated key; use a new key for a genuinely new voucher.";
delete schemas.Item.properties.order_due_date;
delete schemas.Item.properties.purchase_ledger;
schemas.SalesVoucherPush.properties.sales.properties.total_amount.description =
  "Optional. Defaults to the sum of item.amount or quantity × rate. Examples are simple item totals without separate GST/tax/charge postings; this API is not documented as an automatic tax calculator.";
schemas.Item.properties.amount.description =
  "Optional. Defaults to quantity × rate. Supply amount explicitly when needed to match your accounting rules.";
delete schemas.PaymentVoucherPush.properties.payment.properties.narration;
schemas.ReceiptVoucherPush.properties.receipt.properties.bill_type = {
  type: "string",
  description:
    "Defaults to Agst Ref when bill_reference is supplied; otherwise On Account. Omit for default behavior.",
};
schemas.PaymentVoucherPush.properties.payment.properties.bill_type = clone(
  schemas.ReceiptVoucherPush.properties.receipt.properties.bill_type,
);
const statement = spec.paths["/api/v1/ledgers/statement"].post;
delete statement.parameters;
statement.description =
  "Returns the selected company's synced ledger snapshot as JSON. company_id is required; there is no company-name default. Supply dealer_code or ledger_name, with code taking priority. The code must resolve in this company's cache; a missing code does not fall back to a supplied name. Date range is inclusive, YYYY-MM-DD, 1900–2099, from_date ≤ to_date. Connector must be online and a completed company snapshot must exist. Check last_synced_at, sync_status and is_stale. This read does not force a fresh Tally sync. On HTTP 504 use request_id with the ledger statement status endpoint.";
const statementSchema = statement.requestBody.content["application/json"].schema;
statementSchema.anyOf = [{ required: ["dealer_code"] }, { required: ["ledger_name"] }];
for (const key of Object.keys(statementSchema.properties))
  if (!["company_id", "dealer_code", "ledger_name", "from_date", "to_date"].includes(key))
    delete statementSchema.properties[key];
statementSchema.properties.dealer_code.description =
  schemas.PartyLedger.properties.dealer_code.description;
spec.paths["/api/v1/payments/push"].post.description =
  "Create a supplier Payment voucher. payment.party.dealer_code may replace payment.party.ledger_name. payment.payment.ledger_name is the cash/bank ledger and remains required. amount must be positive. With bill_reference supplied, bill_type defaults to Agst Ref; otherwise On Account. Requires an online Connector, open registered company and responsive Tally. Waits for completion; HTTP 504 does not prove failure. Read saved status before retrying.";
const specPath = join(work, "sahyadri-agrovet.openapi.json");
await writeFile(specPath, JSON.stringify(spec, null, 2));

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const code = (label, body) =>
  `<div class="code-panel"><div class="code-heading"><span>${escape(label)}</span><button type="button" class="copy-button">Copy</button></div><pre><code>${escape(typeof body === "string" ? body : JSON.stringify(body, null, 2))}</code></pre></div>`;
const table = (rows) =>
  `<div class="field-list">${rows.map(([name, detail]) => `<div class="field"><code class="field-name">${escape(name)}</code><div class="field-description">${escape(detail)}</div></div>`).join("")}</div>`;
const omissions = {
  sales: [
    [
      "party.ledger_name",
      "Omit when party.dealer_code identifies an existing synced ledger. Omit dealer_code instead when using the exact ledger name.",
    ],
    [
      "items[].stock_item",
      "Omit when items[].item_code is supplied. Omit item_code instead when using the exact stock item name. Codes are strings, including leading zeros.",
    ],
    [
      "voucher_type / voucher_mode",
      "Default to Sales / Item Invoice; the service sets is_invoice to true.",
    ],
    [
      "items[].amount / total_amount",
      "Defaults to quantity × rate / sum of item amounts. These examples have no separately posted GST, tax or charges.",
    ],
    [
      "items[].sales_ledger",
      "Omit only when sales.sales_ledger is provided. Otherwise every item needs its sales_ledger.",
    ],
    [
      "voucher_number",
      "Optional submitted reference. Omission requires compatible Tally numbering configuration; inspect returned voucher_number and submitted_voucher_number.",
    ],
    [
      "unit / batch",
      "Use the actual stock unit. Batch/godown-managed items may need batch.name and batch.godown; optional at API level does not remove native Tally requirements.",
    ],
  ],
  receipt: [
    [
      "receipt.party.ledger_name",
      "Omit with a valid synced receipt.party.dealer_code. This is the customer identity.",
    ],
    [
      "receipt.payment.ledger_name",
      "Required cash/bank ledger name. dealer_code does not replace this field.",
    ],
    [
      "bill_reference / bill_type",
      "Omit both for On Account. Supply an existing bill_reference for Agst Ref; bill_type may then be omitted.",
    ],
    [
      "voucher_type / voucher_number / custom_fields",
      "Type defaults to Receipt. Number is optional subject to Tally configuration. UDF fields may be omitted; supply only actual configured Tally UDF names and scalar values.",
    ],
  ],
  payment: [
    [
      "payment.party.ledger_name",
      "Omit with a valid synced payment.party.dealer_code. This is the supplier identity.",
    ],
    [
      "payment.payment.ledger_name",
      "Required cash/bank ledger. The outer payment is the voucher object; the inner payment identifies the cash/bank account.",
    ],
    [
      "bill_reference / bill_type",
      "Omit both for On Account; an existing supplier bill_reference defaults bill_type to Agst Ref.",
    ],
    [
      "voucher_type / voucher_number / custom_fields",
      "Type defaults to Payment. Number is optional subject to Tally configuration. Omit custom_fields unless required UDF names are configured.",
    ],
  ],
  statement: [
    [
      "ledger_name",
      "Omit when dealer_code is supplied. Without dealer_code, send ledger_name. A missing or ambiguous code fails; no name fallback.",
    ],
    [
      "company_id / from_date / to_date",
      "All remain required. Company name cannot replace company_id. Dates are inclusive YYYY-MM-DD strings.",
    ],
    [
      "data freshness",
      "Response is cached data. Inspect last_synced_at, sync_status and is_stale; no automatic fresh Tally export is implied.",
    ],
  ],
  ledger: [
    [
      "ledger.name / ledger.parent",
      "Both required even when dealer_code is present. Creation needs a new ledger name and an existing parent group; ledger_name is not the creation field.",
    ],
    [
      "ledger.dealer_code",
      "Optional; omitted value becomes an empty code. Send a unique code now if later voucher/statement requests will use it.",
    ],
    [
      "ledger.bill_wise",
      "Optional JSON boolean, default false. true enables bill-wise balances; it does not create historical opening bill allocations.",
    ],
    [
      "alias / description / credit_details / mailing_details / tax_details",
      "Optional. Omit whole detail objects when unused. Do not send empty objects or unsupported fields. Use actual valid tax data.",
    ],
    [
      "bank_details",
      "Omit or send null for no party banking. If supplied, account_holder_name, bank_name and string account_number are required; branch and ifsc_code are optional.",
    ],
    [
      "opening_balance",
      "Omit to send no explicit opening. If supplied, amount is a non-negative JSON number with at most two decimals and type is Dr or Cr. Opening belongs to company Books From, not a later financial-year opening.",
    ],
    [
      "unsupported fields",
      "Contact/mobile/email and opening bill allocations are not supported by ledger creation. Existing ledgers are not altered.",
    ],
  ],
};
const titles = {
  sales: "Sales",
  receipt: "Receipt",
  payment: "Payment",
  statement: "Ledger Statement",
  ledger: "Ledger creation",
};
const exampleGuide = Object.entries(samples)
  .map(
    ([group, entries], index) =>
      `<section class="guide" id="examples-${group}"><p class="section-kicker">${index + 1} of 5</p><h2>${titles[group]}</h2><h3>Fields you can omit</h3>${table(omissions[group])}${Object.values(
        entries,
      )
        .map(
          ({ summary, value }) =>
            `<h3>${escape(summary)}</h3>${code("Complete request body", value)}`,
        )
        .join("")}</section>`,
  )
  .join("");
const intro = `<section class="hero" id="overview"><p class="eyebrow">Client integration guide · 23 November 2026</p><h1>Sahyadri Agrovet <span class="accent">API documentation</span></h1><p class="lead">Sales, Receipt, Payment, Ledger Statement and Ledger creation, with complete requests using names or codes and examples of omitted fields.</p><div class="base-url"><span class="section-kicker">Configured production base URL</span><code>{{BASE_URL}}</code></div><p>Examples use fictional dealers, suppliers, item codes and bank details. Replace them with actual Tally masters and the company ID assigned to your client. The example ID 01 is not a confirmed Sahyadri Agrovet company mapping.</p></section>
<section class="guide" id="authentication"><h2>Authentication and prerequisites</h2><p>Send these headers on every documented endpoint. Use the client credentials supplied for your integration; credentials are not included in this file.</p>${code("HTTP headers", "X-Client-ID: YOUR_CLIENT_ID\nX-API-Key: YOUR_API_KEY\nContent-Type: application/json")}<p>Use an online Connector and the registered company's ID. Voucher and ledger creation require responsive Tally and the target company open. Obtain the actual company ID from your integration administrator before testing. Initial company sync is required for dealer_code / item_code resolution and Ledger Statement. Ledger creation itself does not require a prior accounting snapshot.</p><p>Keep the company scoped correctly: create requests use destination.company_id; Ledger Statement uses company_id at the top level. Do not send a client_id in the JSON payload.</p></section>
<section class="guide" id="identity"><h2>Names codes and required fields</h2>${table([
  [
    "ledger_name → dealer_code",
    "Sales / Receipt / Payment use party.dealer_code inside the voucher. Ledger Statement uses top-level dealer_code. Creation uses ledger.name and optional ledger.dealer_code.",
  ],
  [
    "stock_item → item_code",
    "Sales items may use item_code instead of stock_item. item_code maps to the Tally Stock Item Part No. (MAILINGNAME), not its alias or MasterID.",
  ],
  [
    "dealer code source",
    "This project's dealer_code is mapped from the Tally ledger Narration field. A newly created dealer code must reach the Connector cache before code based voucher or statement lookup.",
  ],
  [
    "missing or duplicate codes",
    "Code lookup is scoped to the selected company's synced master data. Unknown codes fail; duplicate matches fail. Stock item codes never fall back to a supplied stock_item name.",
  ],
  [
    "omitted is different from blank",
    "Remove fields you are not using. Do not replace a missing name/code with an empty string or null. Send company IDs and codes as strings to preserve leading zeros.",
  ],
])}<p>Use one party identity form for normal requests. In the voucher Connector, a code not found locally can use a supplied party ledger name for a separate recovery path. This guide's code-only examples require an existing synced code and do not rely on automatic master creation. Ledger Statement never uses that fallback.</p></section>
${exampleGuide}
<section class="guide" id="request-lifecycle"><h2>Results status and retries</h2><p>Create calls wait for Connector/Tally results. A completed successful creation returns HTTP 200 with status succeeded. A voucher response's voucher_number is authoritative only when returned from Tally; it may be null. submitted_voucher_number is the submitted reference and is not proof of Tally numbering.</p><p>HTTP 504 means the waiting deadline expired; the job may still finish. Save request_id and query the matching status endpoint below before resubmitting. HTTP 200 from a status endpoint means the status read succeeded, so inspect the status field rather than assuming the creation succeeded. Status reads are client scoped and do not require an online Connector.</p><p>Use a stable idempotency_key for each operation. It is optional for the three voucher APIs and required for ledger creation. Voucher retries reuse the saved request and do not compare a changed payload. Ledger creation rejects changed payload/company on a repeated key. Do not use a new key just to bypass an uncertain earlier result.</p><p>Ledger creation is create-only and verifies the ledger by read-back. A conflict or uncertain result needs inspection, not automatic alteration. Its cache refresh is asynchronous; queued does not mean all reports are already updated.</p>${table(selected.filter(([, method]) => method === "get").map(([path]) => ["GET " + path, "Use the request_id returned by the matching create/report call."]))}</section>
<section class="guide" id="errors"><h2>Responses and errors</h2><p>JSON responses use success, code, type and message. Voucher results and ledger creation results are at the top level. Ledger Statement success puts its report in data; statement status puts the completed report in statement.</p>${table(
  [
    ["200", "Operation completed, or saved status retrieved. Inspect success and status."],
    ["400 / 401", "Invalid fields / missing or invalid client credentials."],
    [
      "404 / 409",
      "Unknown request, company or identity / duplicate code, ambiguous identity, existing ledger or other conflict. Inspect the error message.",
    ],
    [
      "502 / 503",
      "Tally rejection or upstream failure / Connector, Tally or required cache unavailable.",
    ],
    ["504", "Wait timeout; preserve request_id and read status before retrying."],
  ],
)}${code("Illustrative validation error", { success: false, code: 2001, type: "BAD_REQUEST", message: "Invalid Sales Voucher request.", errors: [{ field: "sales.items[0].stock_item", message: "item_code or a valid stock_item name up to 500 characters is required." }] })}<p>Request examples have been checked against the current Server validators. Success responses in the reference are illustrative; no live Sahyadri Agrovet transaction has been executed to generate this document.</p></section>`;
let template = await readFile(join(docs, "static-docs.template.html"), "utf8");
template = template.replace(
  /<section class="hero" id="overview">[\s\S]*?(?=<div class="empty-state")/,
  () => intro,
);
template = template.replace(
  /<p class="nav-label">Getting started<\/p>[\s\S]*?(?=<p class="nav-label">API reference)/,
  () =>
    `<p class="nav-label">Integration guide</p><a class="nav-link active" href="#overview">Overview</a><a class="nav-link" href="#authentication">Authentication</a><a class="nav-link" href="#identity">Names and codes</a>${Object.entries(
      titles,
    )
      .map(
        ([group, title]) => `<a class="nav-link" href="#examples-${group}">${title} examples</a>`,
      )
      .join(
        "",
      )}<a class="nav-link" href="#request-lifecycle">Status and retries</a><a class="nav-link" href="#errors">Errors</a>`,
);
template = template
  .replaceAll("Tally Sync API Documentation · Flowups", "Sahyadri Agrovet API Documentation")
  .replaceAll("Flowups documentation home", "Sahyadri Agrovet documentation home")
  .replace('class="brand-name">flowups', 'class="brand-name">Sahyadri Agrovet')
  .replaceAll("Updated 28 October 2026", "Updated 23 November 2026")
  .replaceAll("flowups · Tally Sync API", "Sahyadri Agrovet · Tally API");
template = template.replace(
  /content="Flowups Tally Sync API documentation\.[^"]*"/,
  'content="Sahyadri Agrovet API guide for Sales Receipt Payment Ledger Statement and Ledger creation with code based examples and optional fields."',
);
const templatePath = join(work, "sahyadri.template.html");
await writeFile(templatePath, template);
execFileSync(process.execPath, [join(docs, "build-static-docs.mjs"), specPath, templatePath, out], {
  stdio: "inherit",
});
const html = await readFile(join(out, "index.html"), "utf8");
const published = JSON.parse(
  html.match(/<script type="application\/json" id="openapi-spec">\s*([\s\S]*?)\s*<\/script>/)[1],
);
assert.equal(Object.keys(published.paths).length, 10);
assert.ok(!/\{\{[A-Z_]+\}\}/.test(html), "No unresolved page placeholders");
await writeFile(
  join(out, "sahyadri-agrovet.openapi.json"),
  JSON.stringify(published, null, 2) + "\n",
);
await writeFile(
  join(out, "READ-ME.txt"),
  "Sahyadri Agrovet API Documentation\n\nOpen index.html in a browser. It works offline and has request examples, fields, status routes, responses, search, copy buttons and an OpenAPI download.\n\nImport sahyadri-agrovet.openapi.json into Postman or another OpenAPI client if needed. examples/ contains ten validated JSON request bodies. These are fictional examples; use your actual credentials, registered company ID, ledgers and item codes. No live customer transaction was performed.\n\nScope: Sales, Receipt, Payment, Ledger Statement, Ledger creation and their saved status endpoints only.\n",
);
console.log(
  "Validated 10 request examples against current Server validators. Published five API groups and five supporting status routes.",
);

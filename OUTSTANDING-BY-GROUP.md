# Cached group Outstanding with reference filtering

POST /api/v1/outstanding/byGroup

```json
{
  "company_id": "02",
  "group": "Karnataka Salesman",
  "referece": "PGR",
  "to_date": "2026-12-02",
  "apply_ageing": "yes"
}
```

Headers: X-Client-ID, X-API-Key, Content-Type: application/json.
For Postman use "{{company_id}}" without literal * wrappers around the ID.

All report data comes from the last fully published SQLite snapshot.
The Connector must be online; Tally may be closed. The request performs no Tally
discovery, XML export, live bill read or automatic fallback.

The requested spelling referece is supported; reference is an alias. A supplied
filter must be a nonempty string up to 500 characters without control characters.
Both aliases must agree if supplied together. Matching ignores case and searches
anywhere in the bill reference: PGR matches "Tax890 ~ PGR", but not "Tax890 ~ FCO".
Percent signs, underscore and punctuation are literal, not wildcard/regex syntax.
Omit the filter for every cached pending reference.

The complete dynamic subtree is resolved from the group hierarchy saved with the
same voucher snapshot. Ledgers directly under the selected group and below any
number of descendant levels are eligible. Output includes only ledgers with
matching pending bills and their group paths. There is no API pagination.

Opening pending references are carried forward, then all in-period cached bill
allocations through to_date are applied by ledger/reference before filtering.
Fully settled references are omitted. Totals include only matching pending bills,
not the complete ledger balances or nonmatching reference categories.

The standard success envelope contains data with company_id, company, group,
referece, includes_subgroups:true, groups for matching paths, as_of_date,
scanned_ledger_count (the whole selected subtree), ledger_count (matching ledgers),
bill_count, bills_complete:true, ledgers, total_debit_balance,
total_credit_balance, total, total_direction and totals_scope:"matching_bills".
Each ledger has ledger_name, dealer_code, parent_group, group_path, bills,
bill_count and net total/direction. Each bill includes reference, date, due_date,
opening amount/direction and pending amount/direction.

Source metadata is source:"local_sqlite", last_synced_at, opening_bills_synced_at,
sync_status and is_stale. During refresh, the previous complete snapshot remains
readable. Old saved rows or unfinished chunks are never combined with new
master-only data. Amounts are absolute with separate Dr/Cr direction; zero net
uses null. No matches returns empty lists and zero totals.

## Optional bill-date ageing

Pass `"apply_ageing": "yes"` to calculate age in calendar days from each original
bill date to the resolved `as_of_date` (`to_date`, or today's UTC date when omitted).
`"no"` is the default; omitting the field preserves the existing response shape.
Only the exact strings `yes` and `no` are accepted. Due dates, receipt dates and
financial-year start dates do not determine this age.

The fixed defaults are 0–30, 30–60, 60–90, 90–120, 120–150, 150–180 and 180+ days.
The lower bound is included and upper bound excluded: day 30 belongs to 30–60;
day 180 belongs to 180+. The last bucket has `from_days:180, to_days:0`, where 0
means no upper bound. This explicit boundary rule prevents overlapping counts.

Each matching bill gains `age_days` and `ageing_bucket`. Every ledger and the
complete report gain an `ageing` object with `basis:"bill_date"`, `as_of_date`,
`boundary_rule:"from_inclusive_to_exclusive"` and all seven `buckets`.
Each bucket contains `label`, `from_days`, `to_days`, `bill_count`,
`total_debit_balance`, `total_credit_balance`, `total` and `total_direction`.
Amounts use the remaining pending balance after receipts/adjustments, filtered by
the requested reference. Dr and Cr totals are separate; net amounts are absolute
with a separate direction. Original report totals and bill fields are unchanged.
Empty results retain seven zero buckets. Invalid/missing/future bill dates return
409 instead of silently guessing an age or using a due date.

Ageing uses the existing published cache and needs no additional Tally request
or re-sync when the cached bill data is already complete. Existing readiness
requirements below still apply. Update both Server and Connector; an older
Connector that ignores ageing is rejected when `apply_ageing` is `yes`.

## One-time cache upgrade

Older opening-only caches lack group hierarchy and historical pending references.
Run Start/Resume Sync once for the same company/period with Vouchers selected.
The manual full sync saves groups and refreshes opening balances/references, then
publishes them with vouchers atomically. Do not delete the cache. Unchanged
voucher details in the current supported cache format are reused.

This preparation happens during manual sync, not an API request:
- When the period begins at Books From, read original master opening allocations.
- For a later period, read native pending references as of the preceding day in
  bounded batches, not an export of every historical voucher.
- Verify the opening references before saving the reusable baseline.
- Subsequent automatic syncs reuse that baseline without another bill-reference
  scan. Group parent changes are included in normal master change checks.
- Every manual full Start/Resume Sync re-reads the opening references, including
  reference-only edits that leave ledger IDs and balances unchanged. The direct
  period opening is refreshed too. No extra checkbox is needed for the current
  Connector source. The separate opening_bills_synced_at timestamp identifies
  when those references were prepared.
- Resume keeps committed voucher chunks and revalidates/reuses unchanged voucher
  details; refreshing opening references does not clear voucher checkpoints.
- If a refreshed opening balance no longer matches the saved bill baseline,
  readiness is cleared rather than treating stale references as complete.

Missing group metadata or opening references returns 409 with a Start/Resume
message. Nothing is invented from a total opening balance and no live fallback
is attempted. Request dates must lie within the saved voucher period.

The full report logs in the Electron terminal under:
[Outstanding/byGroup] Cached hierarchy and matching pending bills:

Timeout setting OUTSTANDING_RESPONSE_TIMEOUT_MS defaults to 15000 ms.
If a timeout returns request_id, poll:
GET /api/v1/outstanding/byGroup/{request_id}/status
with the same credentials. Successful status includes the cached outstanding report.

The former /byGroup/bills and status URLs remain aliases for cache-only reads.
Single-ledger totals and PDF routes retain their existing behavior.
Both Server and Connector need the update; an old Connector reply is rejected.
Even the wire marker avoids enabling the earlier live-report branch.

[Implementation and verification](OUTSTANDING-HIERARCHY-BILLS.md).
Saved request: docs/outstanding-by-group.http.


## PDF download

POST /api/v1/outstanding/byGroup/pdf accepts the same body and authentication
as the JSON endpoint, including referece/reference and apply_ageing. The response
is an application/pdf attachment, not a JSON-wrapped or Base64 PDF. Save/download
the response in Postman or use a binary response in the calling application.
Existing /outstanding/pdf for one ledger remains unchanged.

The PDF follows Ledger Statement styling: company heading, embedded report fonts,
A4 landscape layout, repeating table headings and page numbers. Ledgers are grouped by their immediate parent (not the root group). Full group
paths remain visible. Multiple ledgers in the same parent are combined once in
that parent's subtotal; descendant parents have their own sections. Each matching
ledger shows bill dates, references, opening amounts, pending amounts, due dates
and ledger totals. The whole report shows Dr, Cr and net matching Outstanding.
With ageing enabled, the seven default ageing slabs are separate amount columns
on the report summary, parent-group ledger summaries and bill details. Each bill
appears in only one amount column; its age, opening amount and due date are kept
in the reference details. Each parent group has ledger rows and a subtotal across
all seven ageing columns and Outstanding. Parent totals aggregate the matching
pending bills in cents with explicit Dr/Cr netting. With ageing disabled, ageing
columns are omitted; parent grouping and totals remain. Amounts keep explicit Dr/Cr direction.

The server renders the same cached Connector result used by JSON; the PDF performs
no additional Tally read, sync, filtering or ageing calculation. Cache readiness,
company ownership, as-of period checks, reference matching and Connector-version
guards remain identical. A stale/in-progress snapshot is labelled in the PDF.
No matching bills produces a valid zero-total report. Existing errors remain JSON,
including 409 for missing bill references. Chromium must be installed/configured
as for the existing Ledger Statement PDF endpoint.

Logic: outstanding-group-pdf.utils.js formats the supplied report;
outstanding-group-pdf.service.js loads outstanding-group.hbs and uses the shared
HTML PDF renderer. Controller/router reuse the existing report handler and
client/Connector guards. No Connector change is required for this PDF addition
when it already supports cached group Outstanding and optional ageing.

Saved request: docs/outstanding-by-group-pdf.http.
Checks: node --test test/outstanding-group-pdf.test.js (local HTTP with a fixture
Connector result and a stub PDF buffer; actual browser PDF rendering is verified
separately with fictional sample data).

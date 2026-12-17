# Cache-only dynamic group Outstanding implementation

Public API: [POST /api/v1/outstanding/byGroup](OUTSTANDING-BY-GROUP.md).
Same company/group/referece/to_date payload; no pagination and no Tally read at report time.

## Read path

Server authenticates the client and resolves the owned company with requireLive:false.
Outstanding remains a cached job type. The requester sets
cached_group_hierarchy_bills:true and explicitly sets the old live marker false.
It accepts only source:"local_sqlite" complete matching reports. Connector fetches
the Server job and calls ledgerSync.outstanding; it never calls companyAccess or
the native hierarchy reader.

ledgerCache.model.js selects the published company dataset and validates the
saved period. cachedOutstandingGroups.model.js reads group_hierarchy from that
snapshot, selects descendant ledger names, then uses parameterized SQLite
queries to read cache_opening_bills and cache_entries/cache_vouchers. No SQL
input is interpolated. All bill adjustments are netted per ledger/reference
before the literal reference filter and group totals.

utils/groupHierarchy.js is a pure arbitrary-depth traversal with cycle and
ambiguity checks. Only matching ledgers and group paths are returned. Staging
and newer partial master components remain excluded while sync is active.
Missing metadata or opening references returns 409; there is no network fallback.

## Write path during normal sync

ledgerSync.source.js exposes groups and openingBillsSnapshot:
- Group Name/Parent metadata is read and verified during ordinary full sync;
  group changes are included in existing version probes.
- Manual sync upgrades missing bill references once, using master opening
  allocations at Books From or pending bill objects at the prior-day cutoff for
  later periods. It never exports every old voucher for this purpose.
- Every manual full Start/Resume Sync reads current opening references twice for
  verification and saves them in the existing scoped opening baseline. The native
  period opening balance is refreshed too. Renaming/deleting refs or editing
  their dates/amounts is detected even if master IDs and total opening are unchanged.
  Saved voucher chunks survive and are reused on Resume; opening refresh does not
  delete checkpoints or force an unchanged voucher download.
- Automatic sync does not invoke openingBillsSnapshot. A verified baseline is
  reused; a refresh that changes its opening values cannot reuse stale refs.
- The published voucher component stores group_hierarchy,
  opening_bills_ready and opening_bills_synced_at alongside its existing period.
  Publication keeps ledgers, vouchers, opening references and hierarchy aligned.
- No cache file reset or table migration is required. Existing sync checkpoint
  and voucher signature validation still apply, including the existing detail
  format upgrade rules.

Historical reference edits are refreshed by ordinary manual full sync; the
opening_bills_synced_at field prevents confusing this baseline timestamp with
the latest voucher sync time.

## Verification

- API dispatch with Tally discovery/export functions set to fail still succeeds
  from SQLite while Tally is stopped.
- Group cases cover deep hierarchy, 61 ledgers without truncation, matching PGR
  references, same references on separate ledgers, receipts, future allocations,
  credits, zero matches, company/client isolation and period bounds.
- A refresh with new staged masters/bills does not change the published report.
- Missing legacy hierarchy and missing opening refs return clear 409 responses.
- Manual Start/Resume refreshes even an already-ready bill baseline; unchanged current-format
  vouchers are not downloaded again. Subsequent automatic and opening checks
  reuse bill references without another scan.
- Sync adapter tests verify Books From master allocations and the prior-day
  pending bill cutoff without historical voucher export.
- The 100,000-voucher cache-refresh test retains unchanged rows and fetches only
  changed voucher details.

Tests: cached-group-outstanding.test.js, sync-bill-references.test.js,
offline-reports.test.js, opening-reuse.test.js, cache-refresh.test.js and Server
outstanding tests. Production cache upgrade requires the user's normal manual
sync; no actual client cache was reset or backfilled by this code change.


Bill-date ageing: optional apply_ageing=yes is validated by the Server; no is the default.
Connector src/main/utils/billDateAgeing.js computes calendar-day ages and default
slabs after bill netting and reference filtering in cachedOutstandingGroups.model.js.
No cache mutation, database migration, Tally read or sync is introduced by ageing.
Connector test/bill-date-ageing.test.js covers all slab boundaries, leap dates,
amount precision, Dr/Cr netting and invalid inputs. The existing cached-group
and Server hierarchy tests cover the cache and request/response integration.


Startup cache preservation: a modern automatic opening refresh that cannot reuse
verified bill references must not overwrite an already bill-ready published
snapshot or its reusable baseline with opening-only data. It returns
OPENING_REFRESH_REQUIRED while retaining the last complete cached reports.
Manual full sync can verify the changed inputs. Tally being closed does not
clear saved references; cached API reads require no Tally discovery or export.
The persisted-cache restart regression covers closed Tally, unchanged startup
checks, changed opening amounts/master lists, and another restart after failure.


Background voucher selection diagnostics: Cache update logs identify changed
masters/vouchers, an opening check and a failed previous run. Voucher selection
logs record the distinct selected/unchanged counts and overlapping reason counts
(forced, new, signature_changed, details_upgrade, ledger_binding, stock_binding).
A stock rename no longer forces every voucher to reload: normal sync already
selects vouchers using the changed item binding. A voucher-type classification
change can still require a full detail refresh. A previous 11,990-row snapshot
and a 12,021-row manifest alone do not prove that only 31 details need fetching;
selection diagnostics distinguish new rows, edits and format/binding refreshes.


## API reads during sync

Group Outstanding and its PDF use the last complete published company snapshot
while a new sync stages changes. Opening-reference readiness and period bounds
still apply. A missing first snapshot returns an explicit error; partial staging
rows are never used to manufacture a report.

Master-data socket jobs run independently instead of one global promise queue.
An in-flight live catalog export cannot hold a cached ledger request behind it.
The native Tally transport still serializes its own requests.

Ledger lists now prefer a saved verified list even when idle. Stock item, voucher
type and godown lists use master_catalogs stored with a complete voucher snapshot.
Normal sync reuses the fetched ledger/stock/type masters, reads the godown list,
verifies catalogs and publishes their metadata atomically with the snapshot.
Stock parent group is included in the stock export; old master checkpoints missing
that field re-read stock master details, without forcing voucher details.

Server skips live preflight for ledgers, stock_items, voucher_types and godowns.
Paths, filters, response arrays and credentials stay the same. stock-availability
continues to be live. During sync a catalog without a saved snapshot returns 503
MASTER_CACHE_NOT_READY immediately, rather than waiting for a live Tally export.
Older caches gain the extra catalogs on the next full sync; no cache deletion is
required. Update both Server and Connector for the cached master behavior.

Checks: cached-api-dispatch.test.js holds a live master job while another completes;
cached-group-outstanding.test.js holds a full sync's voucher request and reads
Group Outstanding plus all four master catalogs before releasing it. Tests use
fictional company data, with Tally discovery/export set to fail for cache reads.
Saved requests: docs/cached-reads-during-sync.http.

Socket report capacity: Server accepts bounded Socket.IO payloads up to 8 MiB
(the previous library default was 1 MiB). A real WebSocket/Socket.IO regression
transfers a 1.2 MB cached-report-shaped payload without disconnecting. This is a
transport allowance, not unlimited report size or a bypass of authentication.

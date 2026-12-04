// Fictional, already-netted Connector data. Ageing is supplied by the Connector.
export function outstandingGroupFixture({ ageing = true, long = false } = {}) {
  const asOf = "2026-12-02";
  const ranges = [[0,30],[30,60],[60,90],[90,120],[120,150],[150,180],[180,0]];
  const bill = (reference, date, age_days, pending_amount, direction = "Dr") => {
    const [from, to] = ranges.find(([from,to]) => age_days >= from && (!to || age_days < to));
    return {
    reference, date, due_date: "2026-12-31", amount: pending_amount, direction,
    opening_amount: pending_amount, opening_amount_direction: direction,
    pending_amount, pending_amount_direction: direction, type: "New Ref",
    ...(ageing ? { age_days, ageing_bucket: to ? `${from}-${to}` : `${from}+` } : {}),
  }; };
  const ledgers = [{ ledger_name: "Example Agro Traders", dealer_code: "KA001",
    parent_group: "Basvaraj Kodli", group_path: ["Karnataka Salesman", "Belgavi Region", "Basvaraj Kodli"],
    bills: [bill("Tax890 ~ PGR", "2026-11-22", 10, 4500),
      bill("Tax891 ~ PGR", "2026-10-03", 60, 12000),
      bill("Advance ~ PGR", "2026-10-03", 60, 500, "Cr")] },
  { ledger_name: "Example Farm Supplies", dealer_code: "KA002", parent_group: "Belgavi Region",
    group_path: ["Karnataka Salesman", "Belgavi Region"],
    bills: [bill("Opening bill ~ PGR", "2026-03-12", 265, 2000),
      bill("Tax892 ~ PGR", "2026-12-02", 0, 1000)] }];
  if (long) {
    ledgers[0].ledger_name = "Example Agro Traders with a long ledger name for a multi-page outstanding report";
    ledgers[0].bills = Array.from({length: 100}, (_,i) => bill(
      `Tax${1000+i} ~ PGR ~ Long reference with product category and branch details ${i}`, "2026-11-22", 10, 4500));
  }
  const summary = bills => ({ basis: "bill_date", as_of_date: asOf,
    boundary_rule: "from_inclusive_to_exclusive", buckets: ranges.map(([from_days,to_days]) => {
      const rows = bills.filter(bill => bill.age_days >= from_days && (!to_days || bill.age_days < to_days));
      const debit = rows.filter(bill => bill.pending_amount_direction === "Dr").reduce((sum,bill) => sum+bill.pending_amount,0);
      const credit = rows.filter(bill => bill.pending_amount_direction === "Cr").reduce((sum,bill) => sum+bill.pending_amount,0);
      return { label: to_days ? `${from_days}-${to_days}` : `${from_days}+`, from_days, to_days,
        bill_count: rows.length, total_debit_balance: debit, total_credit_balance: credit,
        total: Math.abs(debit-credit), total_direction: debit>credit ? "Dr" : debit<credit ? "Cr" : null };
    }) });
  for (const ledger of ledgers) {
    ledger.bill_count = ledger.bills.length;
    ledger.total = ledger.bills.reduce((sum,bill) => sum + bill.pending_amount*(bill.pending_amount_direction === "Dr" ? 1 : -1),0);
    ledger.total_direction = "Dr";
    if (ageing) ledger.ageing = summary(ledger.bills);
  }
  const allBills = ledgers.flatMap(ledger => ledger.bills);
  const totalDebit = allBills.filter(bill => bill.pending_amount_direction === "Dr").reduce((sum,bill) => sum+bill.pending_amount,0);
  const totalCredit = allBills.filter(bill => bill.pending_amount_direction === "Cr").reduce((sum,bill) => sum+bill.pending_amount,0);
  return { company: "Example Agro Pvt. Ltd.", company_id: "02", group: "Karnataka Salesman",
    referece: "PGR", includes_subgroups: true, source: "local_sqlite", bills_complete: true,
    totals_scope: "matching_bills", as_of_date: asOf, ledgers, ledger_count: ledgers.length,
    bill_count: allBills.length, total_debit_balance: totalDebit, total_credit_balance: totalCredit,
    total: totalDebit-totalCredit, total_direction: "Dr", is_stale: false, sync_status: "ready",
    last_synced_at: "2026-12-02T09:00:00.000Z", ...(ageing ? { ageing: summary(allBills) } : {}) };
}

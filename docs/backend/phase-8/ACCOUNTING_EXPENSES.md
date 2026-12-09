# Company expenses / actual cash out

Implements the cash-expense side missing from the original cashflow report.

## Ledger

`expenses` records actual payments only, with:

- category: `contractor_fee | commission | materials | other`
- amountCents
- paidAt
- method: cash / FPS / transfer / cheque
- reference, notes
- optional workOrder / contractor / commissionPayout links
- createdBy

Commission payout marking as **paid** automatically creates one `commission` expense using the payout net total and a unique `commissionPayoutId`. It creates a positive expense for a positive net, a negative expense (recovery) for a negative adjustment net, and no expense when net is zero.

## APIs

- `GET /api/v1/expenses?from=YYYY-MM-DD&to=YYYY-MM-DD&category=...`
- `POST /api/v1/expenses`
- `DELETE /api/v1/expenses/:id`

`expense.manage` is held by `finance`, `finance_supervisor`, `admin`.

## Reports / UI

- `GET /reports/cashflow` now adds `expensesOutCents`, `expensesCount`, and per-period `expensesOutCents`; `netCashCents = cashIn − refundsOut − expensesOut`.
- `/expenses` company-expense page: record, filter by date/category, totals by category, delete with audit.
- Cashflow page shows cash in, refunds, company expenses, net cash and receipt memo.

Accrued work-order costs remain in the accounting report; they are not automatically treated as paid expenses. A contractor payment must be recorded in `expenses` when actually paid.

## Review fixes (E1–E9)

- Manual `commission` expense is rejected; commission expense is system-generated only from a paid payout.
- Auto commission expense cannot be deleted; `DELETE /expenses/:id` returns `EXPENSE_FROM_PAYOUT`.
- Expenses are voided (`voided_at`, `voided_by`, `void_reason`), never hard-deleted; void + audit in one transaction.
- `paidAt` uses `isValidDate`; invalid calendar dates return 400.
- Expense create accepts `Idempotency-Key`; same actor/payload replays the same row, changed payload returns 409.
- Expense list supports `page/pageSize`, returns total/by-category totals, and clears stale UI errors.
- Materials expenses can link `supplierId`; supplier is returned/displayed in the list.
- Cashflow excludes voided expenses.
- Accounting adds `cashExpensesCents` and `accruedTotalExpensesCents`; labels distinguish Accrual vs Cash. The misleading cross-population `expenseVarianceCents` was removed. Commission net uses reversals.
- Work-order accounting expense subtracts `materialDeductionAmountCents`.
- Commission basis collected no longer subtracts refund reversal twice.
- Active commission payout period+basis has a partial unique index.
- Invoice delete checks commission entries to avoid FK 500.

## Re-check H6–H10

- Accounting now returns both `accrualNetProfitCents` and `cashNetProfitCents`; `netProfitCents` is a deprecated alias for `accrualNetProfitCents`.
- Cash expenses (including rent/materials/other and paid commission) affect `cashNetProfitCents`.
- `expenseVarianceCents` (a misleading cross-population variance) was removed from the API/UI.
- Commission reversal keys include role; same person in multiple roles no longer receives the same reversal multiple times. Legacy reversals without a role are allocated proportionally across same-name role rows by commission; unallocated amounts are excluded from rows and returned as warnings.
- Negative regular commission batches are rejected; negative adjustments create a negative commission expense (recovery). Positive adjustments create a positive commission expense.
- Multiple paid adjustments are allowed; only one draft/approved adjustment per parent.
- Payout stale checks now include invoice changes, new payments, refund changes and a recomputed ledger snapshot.
- Preflight/report scripts:
  ```bash
  pnpm db:preflight-payouts
  pnpm db:report-legacy-commission-expenses
  ```

## Formal P&L basis: Accrual

Product decision: management P&L is **accrual**.

- Project cost: work-order assignment fee + extra works, less material deduction.
- Overhead accrual: recorded `materials` and `other` expenses, plus unlinked `contractor_fee`; commission is excluded because it is accrued separately.
- Commission: gross commission less invoice-basis reversals.
- `accrualNetProfitCents` is the formal P&L and `netProfitCents` now aliases it.
- `cashNetProfitCents` remains a cashflow reference only.
- `cashExpensesCents` remains actual paid company expenses.

## API semantics

- `accrualNetProfitCents`: formal accrual P&L, including project accrual, overhead accrual and net commission.
- `cashNetProfitCents`: cashflow reference only.
- `netProfitCents`: deprecated alias of `accrualNetProfitCents`; kept for compatibility only.
- `plBasis`: `"accrual"`.
- Legacy manual commission expenses are excluded by default from expense totals, cashflow and accounting cash expense. `GET /expenses` exposes `excludedLegacyCommissionCents`, `legacyManualCommissionCount` and an `includeLegacyCommission=true` reconciliation view.


## Legacy reversal allocation

Role-qualified reversals are applied only to their role. Legacy reversals without a role are allocated across same-name role rows (only rows with commission > 0) by commission proportion, with largest-remainder handling and `sales → supervisor → head` tie-break. If no role row exists, the amount is not silently assigned to sales; it is excluded and returned through `dataQualityWarning` / unallocated amount fields.

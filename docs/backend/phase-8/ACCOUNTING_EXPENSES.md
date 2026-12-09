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

Commission payout marking as **paid** automatically creates one `commission` expense using the payout net total and a unique `commissionPayoutId`. It does not create an expense when net total is zero or negative.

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

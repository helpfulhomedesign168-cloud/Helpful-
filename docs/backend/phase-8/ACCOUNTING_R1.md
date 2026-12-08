# Accounting R1 — reporting correctness & visibility

Scope implemented: ACC-001 to ACC-006. No schema migration and no invoice status enum change.

## APIs

| Endpoint | Capability | Notes |
|---|---|---|
| `GET /reports/summary` | `report.read` | Adds `refundedCents`, `netBilledCents`, `netCollectedCents`; includes refunded invoices, excludes only voided |
| `GET /reports/accounting` | `report.read` | Adds refund/net fields per job, totals and 6-month cohort trend; refunded invoices are not excluded |
| `GET /reports/cashflow?from=&to=&groupBy=` | `report.read` | Cash in uses `payments.paid_at`; refund out uses completed `cancellation_cases.completed_at`; HKT |
| `GET /reports/refunds?from=&to=&status=` | `report.read` | Default completed; `all` uses created date; HKT |
| `GET /receipts` | `payment.read` | Register with date/invoice/customer/q filters, page/pageSize, filtered totals |
| `GET /invoices/:id` | `invoice.read` | Adds derived `refundStatus` and `outstandingCents`; existing gross/refund/net remain |

## Formulas

- `grossBilled = sum(invoices.totalCents)` excluding `voided`
- `refunded = sum(completed cancellation_cases.refundAmountCents)` for non-voided invoices
- `netBilled = max(0, grossBilled - refunded)`
- `grossCollected = sum(invoices.validPaidCents)` excluding `voided`
- `netCollected = max(0, grossCollected - refunded)`
- `outstanding` only open invoices; refunded/voided = 0
- invoice `refundStatus`: none / partial / full from `refunded` vs `validPaid`
- cashflow uses payment `paid_at` (date) and refund `completed_at` (HKT timestamp)

## Decisions / defaults

- D1: accounting stays accrual; cashflow is cash basis.
- D2 (R2): partial refund status is not added in R1; invoice status remains `refunded`, detail derives partial/full.
- D4: `finance_supervisor` does not register payments or issue receipts; `finance` and `finance_supervisor` can view reports/receipts; `invoice_clerk` can view receipts.
- D9: new cashflow/refund/receipt date boundaries use `Asia/Hong_Kong`; legacy accounting labels `timezone: "UTC"`.
- Refund deductions are disclosed separately, not netted into refund amount.
- `refund > collected` does not produce a negative net; accounting returns a data-quality warning.

## UI

- Accounting dashboard: Gross / Refund / Net cards, per-job refund and net columns, six-month refund/net trend.
- `現金收入` page for cashflow.
- `收據登記` page for receipt register.
- `退款報表` page for completed/all refunds.
- Nav and route guards follow capabilities; API remains final authorization.

## Verification

- `tsc`, `api:typecheck`, Vitest (55 tests) pass.
- Local read-only API smoke: summary, accounting, cashflow, refunds, receipts and invoice detail all returned 200.
- Permission smoke: cs 403 for reports/receipts; invoice_clerk 200 receipts/403 reports; finance_supervisor 200 both.


## Follow-up fixes after UAT

- Refund completion now persists the visible form before calling `complete`; uploads preserve unsaved form fields.
- Completed refund cases lock all fields and show a read-only completed status.
- Invoice detail's refund button opens an existing pending/completed case instead of showing `CASE_EXISTS`.
- Refund report defaults to `status=all` and shows completed/pending counts and amounts; completed-only remains available.
- R1 report pages use the existing `PageHead`, `list-panel`, `business-order-toolbar`, `accounting-kpis`, `report-table` and `Pagination` design-system patterns.

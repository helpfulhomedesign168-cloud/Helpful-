# Accounting R2 — control and management reporting

Scope: ACC-007, ACC-008, ACC-009.

## ACC-007 — partially_refunded

- Migration `0041_partially_refunded`: adds enum value only.
- Migration `0042_accounting_r2_indexes`: reporting indexes only.
- Partial backfill is a post-migration script because PostgreSQL/Drizzle run pending migrations in one transaction and cannot use a newly-added enum value in that same transaction:

```bash
pnpm db:backfill-partial-refunds
```

- Completion logic: refund >= valid paid → `refunded`; otherwise `partially_refunded`.
- Reopen restores `paid` / `partially_paid` / `issued` from valid paid.
- Payments, amendments and work-order release are blocked for both refunded statuses.

## ACC-008 — AR aging

`GET /api/v1/reports/ar-aging?asOf=YYYY-MM-DD`

- Open statuses only; outstanding > 0.
- Invoice-date aging (no due date in R2).
- HKT date boundaries and buckets: 0–30, 31–60, 61–90, 90+.
- UI: `AR Aging` finance page.

## ACC-009 — Commission report

`GET /api/v1/reports/commissions?month=YYYY-MM&basis=invoice|collected`

- Invoice basis: invoice total.
- Collected basis: net collected (valid paid − completed refunds).
- Rows split by Sales / Supervisor / Head beneficiary with rate, base, calculated commission, reversal and net.
- Reversals use completed cancellation case `commissionReversals`, normalized to cents.
- Label is Calculated / Accrued, never Paid.
- UI: `佣金報表` page with month and basis selector.

## Verification

- `tsc`, `api:typecheck`, Vitest 56 tests.
- Local partial-refund test: 5,000 paid / 3,000 refund → `partially_refunded`, net paid 2,000, detail refundStatus `partial`.
- `drizzle-kit check`, `drizzle-kit generate` no schema changes.

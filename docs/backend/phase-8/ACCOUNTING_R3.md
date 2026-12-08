# Accounting R3 — commission ledger and payout

Implemented: ACC-012 core. ACC-013 receipt void/reissue and ACC-014 GL export remain optional and are not implemented.

## Ledger

- `commission_payouts`: period + basis (`invoice|collected`) batch, draft/approved/paid/cancelled, totals, approver/paid timestamps.
- `commission_entries`: one row per payout + invoice + beneficiary + role, with base, rate, calculated commission, refund reversal, net and status.
- Payout creation snapshots the R2 commission calculation; it does not rewrite historical entries.
- `GET /commission-payouts`
- `GET /commission-payouts/:id`
- `POST /commission-payouts` (create draft)
- `POST /commission-payouts/:id/approve`
- `POST /commission-payouts/:id/paid`
- `POST /commission-payouts/:id/cancel`

Capability: `commission.payout` (admin, finance_supervisor). Reads use `report.read`.

## Controls

- One active batch per period + basis.
- Only draft can be approved; only approved can be paid; draft/approved can be cancelled.
- Approve/pay re-checks whether a completed refund was updated after batch creation; if so returns `PAYOUT_STALE`.
- Every create/approve/pay/cancel writes `audit_logs`.
- Entries show Calculated / Accrued / Payable / Paid, never silently treated as paid.
- Reversal is included in each ledger row from completed cancellation cases.

## Migration / fresh DB

- `0043_commission_payouts.sql` creates the two tables, enums and indexes.
- Fresh DB migration tested end-to-end with all 44 migrations.
- Staging/production apply with `pnpm db:migrate`.

## Not implemented (optional)

- ACC-013 receipt void/reissue.
- ACC-014 GL / journal export.
- Multi-refund ledger adjustments after a payout is paid; a later refund requires a new adjustment batch or R3 extension.

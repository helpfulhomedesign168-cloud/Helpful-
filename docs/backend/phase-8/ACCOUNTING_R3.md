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
- Approve/pay re-checks refunds, invoice/payment updates and the recomputed ledger snapshot; if changed it returns `PAYOUT_STALE`.
- Every create/approve/pay/cancel writes `audit_logs`.
- Entries show Calculated / Accrued / Payable / Paid, never silently treated as paid.
- Reversal is included in each ledger row from completed cancellation cases.

## Migration / fresh DB

- `0043_commission_payouts.sql` creates the two tables, enums and indexes.
- Fresh DB migration tested end-to-end; current migration count 48.
- Staging/production apply with `pnpm db:migrate`.

## Not implemented (optional)

- ACC-013 receipt void/reissue.
- ACC-014 GL / journal export.
- Multiple paid adjustments are supported; later refunds create a cumulative adjustment batch. Abandoned numbers/reservations are not released automatically.

## Paid payout adjustments

- `commission_payouts.adjustment_of_id` links an adjustment batch to a paid parent.
- The baseline for a new adjustment is the parent plus all prior `paid` adjustment entries, not the original parent alone.
- `POST /commission-payouts/:id/adjust` requires a paid parent and no existing draft/approved adjustment; paid adjustments do not block a later adjustment.
- It snapshots the difference between current commission and the paid parent entries (including refund reversals) and creates a draft adjustment batch.
- Adjustment batches use the same approve/pay/cancel workflow; the active period/basis unique index excludes adjustment batches.
- A positive adjustment paid creates a positive commission expense; a negative adjustment creates a negative commission expense (recovery). Zero creates none.

## Re-check updates

- Multiple paid adjustments are allowed; only draft/approved adjustments block another.
- Negative adjustments create a negative commission expense when paid, representing recovery; positive adjustments create a positive expense.
- Role-aware reversals prevent the same person being reversed separately for every role.
- Stale checks now include invoice updates, new payments, cancellation updates and a recomputed ledger snapshot.

## Concurrency hardening

- Payout create/adjust/approve/paid run in PostgreSQL `SERIALIZABLE` transactions.
- Snapshot/stale reads now use the same transaction, not a separate DB connection.
- Serialization conflicts return `409 PAYOUT_CONFLICT`.
- This closes the concurrent refund/payment/invoice race for the payout snapshot; integration test covers invoice-change stale approval.

## Integration tests

Requires a disposable PostgreSQL database:

```bash
createdb r6_integration_test
NODE_ENV=test ALLOW_DESTRUCTIVE_DB_TESTS=1 \
  TEST_DATABASE_URL=postgres://.../r6_integration_test pnpm test:integration
```

For a remote disposable CI database, also set `ALLOW_REMOTE_TEST_DB=1`.

The suite migrates the test DB, seeds minimal invoices, and covers:
- invalid/manual expense validation
- idempotent expense create/replay
- soft void
- paid payout + auto commission expense
- protected auto-expense delete
- negative adjustment and recovery expense
- cumulative second adjustment
- role-qualified reversals and legacy allocation
- HKT month boundaries
- money aggregates above 2.1B cents
- legacy commission exclusion / include flag
- concurrent paid requests
- migration preflight duplicate guard
- stale approval after invoice change

It refuses to migrate or truncate unless `NODE_ENV=test`, `ALLOW_DESTRUCTIVE_DB_TESTS=1`, the database name ends in `_test`, and the host is local or `ALLOW_REMOTE_TEST_DB=1` is explicitly set.

## Migration preflight runbook

`db:migrate` now runs `predb:migrate`, which executes `server/scripts/preflightCommissionPayouts.ts` before DDL.

If duplicate active payouts are reported:

1. Do **not** edit `0045` or `0046`.
2. Finance chooses the canonical payout for each `period + basis` (the newest complete draft is normally kept).
3. Cancel the other active payout through the normal API so its entries become `reversed` and an audit record is written.
4. Re-run `pnpm db:preflight-payouts`; it must return no duplicates.
5. Re-run `pnpm db:migrate`.
6. Do not delete payouts or commission entries directly.

For CI/deploy pipelines that call `drizzle-kit migrate` directly, run `pnpm db:preflight-payouts` as a separate preceding step; npm lifecycle hooks do not fire for direct `drizzle-kit` invocations.

Integration safety: destructive tests require `NODE_ENV=test`, `ALLOW_DESTRUCTIVE_DB_TESTS=1`, a database name ending in `_test`, and either a local host or explicit `ALLOW_REMOTE_TEST_DB=1`. The suite refuses to run before migration/truncation if these conditions are not met.

## Pre-0046 upgrade path

`adjustment_of_id` is added by `0046`. The preflight script detects whether the column exists:

- Column absent: checks duplicates using the pre-0046 predicate (`status in draft/approved/paid` only).
- Column present: additionally excludes adjustment batches.

If an operator sees `column "adjustment_of_id" does not exist`, the preflight script is stale; update it rather than skipping the preflight.

## Unallocated legacy reversals

Payout creation and adjustment creation now fail with `422 UNALLOCATED_REVERSAL` when a legacy reversal name cannot be mapped to a role row. The response includes the unallocated amount and affected invoice IDs, so Finance must reconcile before creating the batch.

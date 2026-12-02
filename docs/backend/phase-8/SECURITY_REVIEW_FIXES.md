# Security Review Fixes

Source: Manus backend security/correctness report (2026-11-30)

## Fixed

### Critical

- **C1** Cancellation PATCH no longer accepts `completed`; only `POST /complete` can complete a refund.
- **C2** `cancellation_cases.invoice_id` is now unique; duplicate cases are rejected; closed invoices cannot start a new case.
- **C3** Payment registration/validation now runs inside a DB transaction that locks the invoice row before checking prior installment, stage amount, total occupied amount, and inserting/validating.

### High

- **H1** `applyValidPayment` locks the invoice row before recomputing `validPaidCents` (no lost update).
- **H2** Invoice status no longer downgrades from `released`; full payment after release stays `released`; work order completion sets invoice `completed`.
- **H3** Customer invoice history requires `invoice.read`; CS can read customer profile but not invoice totals.
- **H4** `admin_staff` no longer gets payment/receipt/refund/invoice-amend/audit capabilities.
- **H5** Catalog writes use new `catalog.manage` capability (admin/admin_staff), not `feature_flags.manage`.
- **H8** Payment validation rejects closed invoices.
- **H9** `setup-production.ts` seeds only when `services` is empty; `--force` is required to overwrite.
- **H10** Production setup now creates all six storage buckets.
- **H12** Payment insert uses `onConflictDoNothing` on idempotency key and returns the existing payment.
- **H13** `invoice_clerk` can open work-order detail consistently with list.
- **H14** Confirmed non-cash payment must be marked cleared.

### Medium

- **M20** `api:typecheck` failure fixed (`users.ts` response typing).
- Role/active user changes now write audit logs.
- Cannot disable own account or remove the last active admin.

## Verification

```text
Concurrent stage payment: 201 + 422; validPaid = 50000
Duplicate cancellation case: 409
PATCH cancellation status=completed: 400
CS customer invoice history: 403; customer profile: 200
admin_staff catalog create: 201
admin_staff payment validate: 403
Work order completion: invoice status = completed
Idempotency key concurrent: 201 + 200 (one payment)
invoice_clerk work order detail: 200
typecheck: passed
api:typecheck: passed
build: passed
unit: 34 passed
```

## Remaining / product decisions

- H6 login rate limiting/lockout: needs shared rate-limit infrastructure or Supabase Auth settings.
- H7 reset password still returns a one-time temporary password (UI requirement); audit added, but email invite flow is a product decision.
- H11 approved custom work does not automatically add an invoice line/price; product decision.
- Medium findings M1-M19 (client-trusted line amounts, cancellation invoice validPaid display, payload limits, JWKS cache, etc.) remain.
- Production remains blocked for final use until remaining review items are triaged.

## Re-check follow-up (R1-R10)

- **R1** Work order completion rejects `refunded`/`voided` invoices.
- **R3** Added `payment.read`; `admin_staff` no longer sees payment ledger/proofs; UI hides payment section and receipt actions for roles without receipt permission.
- **R4** Idempotency-Key is now scoped to the invoice and stores a request hash; cross-invoice or different-payload replay returns 409.
- **R5** Payment reject now runs in a transaction with invoice/payment row locks.
- **R6** Cancellation PATCH and complete both lock case+invoice and re-check inside the transaction.
- **R7** Concurrent duplicate cancellation create maps unique violation to 409.
- **R9** Full payment sets invoice `paid` even when a work order exists; `released` is used below full payment.

### R2 preflight

The unique index has already been applied to the shared staging/production DB. Before applying migration 0025 to any new environment, check duplicates read-only:

```sql
SELECT invoice_id, count(*) AS case_count, array_agg(id ORDER BY created_at) AS case_ids
FROM cancellation_cases
GROUP BY invoice_id
HAVING count(*) > 1;
```

If duplicates exist, archive them and reconcile multiple completed refunds manually before creating the index. Do not delete financial records automatically.

### Still product/infra decisions

- H6 login rate limiting/lockout
- H7 reset-password temporary plaintext vs email invite
- H11 approved custom work pricing/invoice line
- R2 safe backfill for legacy duplicate cancellation cases
- R8 last-admin race (low)
- R11 cancellation case reopen/archive workflow
- M1-M19 medium findings

## Third re-check follow-up (F1-F8)

- **F1** Work order completion now locks the invoice inside the transaction, re-checks refunded/voided, and conditionally updates the invoice.
- **F2** Idempotency conflict fallback re-checks invoice and request hash; cross-invoice/different payload returns 409.
- **F3** Idempotency hash includes confirm, custody, cleared, notes, proofFileId, and actorId.
- **F4** `GET /receipts/:id` now requires `payment.read`; admin_staff cannot read receipt/payment details.
- **F5** Migration 0026/0027 are already applied to the shared DB; do not rewrite history. Deploy order must be `db:migrate` before the new API bundle. 0026 is redundant but retained because it is applied.
- **F6** Cancellation PATCH uses explicit case → invoice locks, matching complete's lock order.
- **F7** One-shot full payment now keeps invoice `paid` after work order creation.
- **F8** Payment list response omits idempotencyKey/idempotencyHash.

### Verification

```text
Idempotency same key, confirm toggle: 201 / 409 / 200
Cross-invoice same key: 409
Admin staff receipt: 403
One-shot/full payment paid status: verified in prior run
Concurrent refund+complete: invoice lock + conditional update
```

### Remaining product decision

- F4 aggregate `validPaidCents` remains visible to `admin_staff` on invoice list/detail. If admin_staff must not see any payment totals, invoice API response fields and UI must be reduced; currently only the ledger/proofs are hidden.

## Decisions batch (2026-12-01)

- **1-B** admin_staff sees aggregate paid totals; ledger/proofs/receipts blocked by payment.read.
- **2-B** cancellation cases can be reopened via `POST /cancellation-cases/:id/reopen`; invoice remains refunded; audit recorded.
- **3-C** login rate limiting delegated to Supabase Auth dashboard settings; no shared app-level limiter yet.
- **4-A** reset password remains a one-time temporary password, with audit.
- **5-A** approved custom work adds an invoice line when no payments exist; if payments have started, approval creates a separate additional invoice linked by `parentInvoiceId`.
- M2: refund status cannot move backwards; client cannot write commissionReversals.
- M3: commission reversals store integer `amountCents`.
- M11: upload limits reduced to 4MB for Vercel compatibility.
- M12: JWKS is cached per URL instead of rebuilt per request.
- M15: accounting 6-month trend now queries the full 6-month range.
- M19: CS custom work list/create restricted to owned work orders.

## Hardening batch (2026-12-01)

- M13: global Postgres error mapping for invalid UUID (`22P02` → 400), FK conflict (`23503` → 409), unique conflict (`23505` → 409).
- M14: payment `proofFileId` must belong to the same invoice (`files.ownerType='invoice'`, `ownerId=invoice.id`).
- M10/M9: service/contractor deletes write audit; service-category deletion rejects non-empty categories.
- M6: added self-FK `invoices.parent_invoice_id` and `users.avatar_file_id → files.id` after verifying zero orphans.
- M7 indexes: pending.
- R8 last-admin race: pending.
- M17 user_grants: table intentionally left unused pending decision.

- M7: added indexes for `invoice_lines.version_id`, `payments.invoice_id/status`, `work_orders.invoice_id`, and `work_order_assignments.work_order_id` (migration 0031).

## Fourth re-check (N1-N7)

- **N1** Custom work request forces `invoiceId = workOrder.invoiceId`; approval requires new `custom_work.approve_invoice` capability (admin/CS supervisor); invoice mismatch returns 422; respond re-checks linkage.
- **N2** Invoice detail returns `refundedCents` and `netPaidCents`; refund values remain visible after a reopened case.
- **N3** Invoice amendment checks `expectedVersion` and uses a conditional `currentVersion` update inside the transaction; stale concurrent edit → 409 `VERSION_CONFLICT`.
- **N4** Line override reason is persisted in `invoice_lines.metadata` with computed/requested amounts and actor, and included in create/amend audit.
- **N5** Custom work `POST /:id/catalog` now requires `catalog.manage`.
- **N6** Existing keyed payment with null hash returns 409 instead of replaying 200.
- **N7** Commission reversals store integer `amountCents`.

## Final hardening (R8/M18)

- **R8** User role/active changes now run in a transaction under `pg_advisory_xact_lock('helpful-admin-users')`; last-admin check and update are serialized. Self-disable remains blocked.
- **M18** `GET /feature-flags` now requires `feature_flags.manage` (admin), closing dormant-role access to flag state.
- **M17** `user_grants` remains empty and intentionally unused; removing it is a product decision, not a security bug.

## Round 5 (N8/N9/N4-R/N5-R/N7-R)

- **N8** Custom work approval without payments now creates a new invoice version, copies all prior lines, appends the custom line, bumps `currentVersion`, updates total and rebuilds the plan. Stale amendment with the old version returns 409.
- **N9** Invoice amendment transaction locks the invoice and re-checks status, payments, work orders, and `expectedVersion` before writing. Payment/refund/work-order races now return 409 `INVOICE_LOCKED`.
- **N4-R** Override metadata/audit is written only when an override is actually applied; non-admin or no-op reasons do not create false audit entries.
- **N5-R** Custom-work UI separates approval and catalog permissions; only admin/admin_staff see the catalog action.
- **N7-R** New commission reversals persist integer `amountCents`; migration 0033 backfills historical `amount` values.
- **N3-R** `expectedVersion` is required for invoice amendments.

## Round 6 corrections

- N7 is now actually fixed in code and bundle: cancellation commission reversals store integer `amountCents`.
- N8-R: the custom-work version copies the base version snapshot; `invoice_lines.sort_order` (migration 0032) preserves copy order and puts the custom line last.
- F1-R: work-order complete uses a conditional `status <> 'completed'` update and skips duplicate audit/notification.
- N2-R documented: `completedAt` means "ever completed" for a reopened case, while `status` is the current state.
- 5-A/4A docs corrected: source invoice with payments creates an additional invoice instead of returning 409.
- 6A docs corrected: `expectedVersion` is now required for invoice amendments.
- F4-R remains Low: UI uses role gate instead of `/me` capabilities; current role matrix is equivalent.
- N1-P: self-approval is blocked; invoice-only custom work is restricted to invoice_clerk/admin_staff/admin (Round 7 B).


## Round 7 (N8-R2/N7-H/N2-R2)

- Added `invoice_lines.sort_order` with migration 0032 and backfill; new versions copy order and append custom work last.
- Migration 0033 backfills legacy `commissionReversals.amount` (dollars) to `amountCents` (integer) while retaining `amount` for compatibility.
- Reopened cancellation displays prior commission reversals with a historical label.

## Round 7 decisions/tests

- N1-P (B): invoice-only custom work limited to invoice_clerk/admin_staff/admin; cs_supervisor uses work orders; self-approval blocked.
- N8-P (A): completed invoices are immutable; custom work creates an additional invoice.
- Legacy commission reversals are normalised at read time and backfilled by migration 0033.
- `invoice_lines.sort_order` (migration 0032) preserves order across custom-work versions.
- Added `tests/security-regression.test.ts` covering line authority, additional-invoice decision, and legacy commission normalisation.
- Existing manual integration checks: custom-work version bump + base lines, stale amendment 409, self-approval 403, admin approval 200.


## Round 8 (M1/L1-L5)

- M1: work-order detail and municipal principal/fallback lines now order by `sort_order, id`; municipal edited lines have `sort_order` and the update route assigns it from array order.
- L1: migration 0032's legacy backfill uses UUID order because original insertion order was never stored; new writes use explicit sort_order.
- L2: migration 0033 guards non-array JSON and orders `jsonb_agg` by ordinality.
- L3: `normalizeCommissionReversals` returns [] for non-array/malformed input and filters null elements.
- L4: docs updated.
- L5: unique indexes enforce `(version_id, sort_order)` and `(municipal_order_id, sort_order)`.
- M1/L5 migrations: `0034_blushing_stardust.sql`.

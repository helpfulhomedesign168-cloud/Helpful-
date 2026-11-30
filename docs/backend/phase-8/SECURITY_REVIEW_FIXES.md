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

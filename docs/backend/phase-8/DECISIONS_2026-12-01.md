# Product Decisions — 2026-12-01

- **1-B** `admin_staff` may see invoice aggregate `validPaidCents`, but not payment ledger, proofs, or receipt details. Current API/UI matches: payment list requires `payment.read`; receipts list requires `payment.read`; payment section is hidden for `admin_staff`.
- **2-B** Completed cancellation cases can be reopened. `POST /cancellation-cases/:id/reopen` sets the case back to `awaiting_transfer` and writes audit; `completedAt` / `completedBy` are retained as "ever completed" history. Invoice stays `refunded`; the single case can be corrected and completed again.
- **3-C** Login rate limiting is delegated to Supabase Auth settings for now. No in-memory limiter is used because Vercel serverless instances do not share memory. Configure Supabase Auth rate limits and monitor 429s.
- **4-A** Reset password keeps the one-time temporary password response; audit is recorded. No email invite flow in this phase.
- **5-A** Approved custom work automatically adds an invoice line and price. If the invoice has no valid/pending payments, it creates a new invoice version and updates the plan. If payment has started, it creates a separate additional invoice linked by `parentInvoiceId`.

## Custom work constraints

- Approval requires `priceCents > 0`.
- Invoice must not be `refunded`/`voided`.
- Line name is `自訂：<description>`.
- Line amount is the approved total; quantity/unit are preserved.
- Existing payment plan is regenerated only when no valid/pending payment exists.

## Sales commission view (A)

Added a live per-Sales accrued commission table to `/accounting`:

- grouped by invoice `salesName`
- shows job count, revenue, Sales commission, supervisor commission, head commission, total
- calculation uses the same 8/6, 4/3/2, head 1% rates

Limitation: grouping uses `salesName` text until `salesUserId`/`supervisorUserId` are added.

## Team fallback (2-A)

- If `invoices.team` is null/invalid, Sales commission still applies.
- Supervisor and Team B head commission are **not** calculated.
- Accounting shows a missing-Team count so the gap is visible.

## Implementation batch 2

- **1C** Invoice line amount is server-authoritative (`quantity × unitPrice`). Admin/finance_supervisor may override only when `amountOverrideReason` is supplied.
- **3A** Invoice detail returns `refundedCents` and `netPaidCents`; UI shows gross paid plus refunded/net.
- **4A** If custom work is approved after payments started, an additional invoice is created with `isAdditional=true` and `parentInvoiceId` set; source invoice is unchanged.
- **5A** Hard delete of services/contractors returns 409 `IN_USE` when referenced; service-category delete rejects categories containing services.
- **6A** Invoice amend requires `expectedVersion`; mismatch returns 409 `VERSION_CONFLICT`; edit UI sends the current version.

## N1-P dual control

- Requester cannot approve their own custom work request.
- Backend returns `403 SELF_APPROVAL_FORBIDDEN`.
- UI disables the approve button for the requester; rejection remains allowed.
- Another authorized approver (cs_supervisor/admin) can approve.

## N1-P decision (B)

Invoice-only custom work is restricted to `invoice_clerk`, `admin_staff`, and `admin`.
`cs_supervisor` must use a work-order-linked request. Self-approval remains blocked for all roles.

## N8-P decision (A)

A `completed` invoice is immutable for custom-work mutations. Even with no valid/pending payments, approval creates a separate additional invoice linked by `parentInvoiceId`; the completed source invoice is unchanged.

## Cutover decisions (2026-12-02)

- **1A**: disposable test DB will be provided before automated concurrency integration tests.
- **2C**: Supabase Auth rate limits are not configured for now; accepted risk documented in `CUTOVER_2026-12-02.md`.
- **3A**: production cutover approved; migrations, deployment, and read-only smoke test completed.

## Manual invoice price (2026-12-04)

- invoice-level `priceAdjustmentCents` + `priceAdjustmentReason` + actor/timestamp
- final total = line total + adjustment
- allowed roles: invoice_clerk / admin
- markup and discount both allowed
- payment plan, commission, refund and receipts continue to use final total
- invoice print shows final total only; line prices remain the book prices

### Manual price reason dropdown

- Options: `Sale報唔啱價`, `環境影響加價`, `其他`
- `其他` reveals a required text input
- Final selected/detail text is stored in `price_adjustment_reason`

## Manual price correction (line-level)

Invoice-level manual total was replaced by per-line manual pricing:

- each invoice line may have `manualAmountCents` + `manualAmountReason`
- allowed roles: invoice_clerk / admin
- invoice total is the sum of each line's final amount
- original computed amount + adjustment + reason are stored in `invoice_lines.metadata`
- reason options: Sale報唔啱價 / 環境影響加價 / 其他
- payment plan, commission, receipts and refund continue to use invoice total

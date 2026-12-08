# Round 9 security/correctness fixes

Reviewed report: Manus Round 9 (`4466113`).

## Fixed

- C1: 0037–0040 added to Drizzle journal; 0037 is idempotent; `db:migrate` applied and verified.
- H1: CS invoice list scoped to own work orders; invoice financial fields redacted without `payment.read`.
- H2: invoice amendment preserves `parentInvoiceId`; edit payload sends parent.
- H3: reverted rewritten 0033 to the production-applied version; added 0039 for numeric guard.
- H4: reset script requires `TEST_DATABASE_URL` or `--allow-production`; durable backup under `backups/`; storage cleanup includes `invoice_handwriting`.
- M1: payment plan validation now returns 422.
- M2: percentage plan uses largest-remainder allocation; no negative installments.
- M3: edit sends custom plan `amountCents`; backend preserves custom amounts.
- M5: invoice create customer update is audited.
- M7: refund reopen clears `completedAt` and restores invoice status; refunded amount only counts completed cases.
- M8: invoice idempotency includes actor/payload hash; mismatch returns 409.
- M9: payment plan percentage schema is integer.
- L1: new services/categories append to the end.
- L3: admin staff names only returned when requester can assign work orders.
- L4: 0039 uses `jsonb_typeof` before numeric cast.
- Added migration journal/file parity test.

## Residual/product decision

- `autoCreateService` still creates a published `自訂` service for invoice creators (requested product behavior); audited and deduped by category/name/unit.
- Existing 0033 migration cannot be re-run; 0039 applies the guard in new environments.
- Drizzle snapshot files for 0037–0040 were not regenerated; journal/runtime migrations are correct.
- Handwriting UI was removed; backend endpoint/columns remain dormant.

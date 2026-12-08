# Round 10 fixes

Reviewed report: Manus Round 10 (`0ff4607`).

## Fixed

- H1 residual: CS customer list/detail scoped to own work orders; customer invoice list, work-order list/detail and municipal list/detail redact `validPaidCents` and grant amounts when caller lacks `payment.read`.
- H1/M3: invoice redaction centralized in `redactInvoiceForRole()` and applied to GET, create, amend and idempotency replay.
- H2: generated and committed 0037 / 0040 snapshots; `drizzle-kit generate` now reports no schema changes.
- M1: reset now deletes storage before DB; aborts with non-zero error if storage cleanup fails; `backups/` ignored by git.
- M2: dormant handwriting upload endpoint removed.
- M5: amend customer PII changes now audited.
- M6: `/staff` returns only role groups relevant to the caller's capabilities.
- M8r: concurrent same-key create catches 23505 and replays same actor/hash; otherwise 409.
- L2: idempotency hash uses canonicalized JSON.
- L5: migration test now checks duplicate tags, monotonic `when`, and 0037/0040 snapshots.

## Residual / product decisions

- M4: auto-created `自訂` services remain published by product request; audit + category/name/unit dedupe added.
- L1: legacy malformed 0033 data on a fresh restore can still fail before 0039; use a preflight/runbook for old backups.
- L3: invoice-level price-adjustment columns remain dormant; line metadata is authoritative.
- L4: catalog `max(sort_order)+1` is not atomic; low-risk ordering race.
- Invoice delete storage errors are still non-fatal; storage-first cleanup was applied to the reset script only.

## Follow-up cleanup

- Customer/work-order/municipal redaction centralised for round 10 H1.
- 0037/0040 snapshots generated; `drizzle-kit generate` returns no changes.
- Invoice-level price adjustment fields now store a line-level summary.
- Catalog list ordering has created_at/id tie-breakers.
- Invoice file cleanup failure writes `invoice_file_cleanup_failed` audit.
- Reset storage cleanup is now storage-first and aborts on failure.

# Product decisions — 2026-12-08

- CS can view all company invoices; financial fields remain redacted without `payment.read`.
- CS supervisor may not need collection progress; keep redacted.
- Free-item catalog services are published immediately.
- Only CS supervisor / superadmin may delete custom catalog items.
- Discount is invoice-level total discount, not per-line; no approval and reason not printed.
- Prepayment across installments is allowed, capped at invoice total.
- Refund >= 50% of invoice total requires finance_supervisor/admin.
- Paid or work-order-released invoices may be amended, but new total cannot fall below valid+pending payments; plan is adjusted without reducing collected stages.
- Unpaid invoice deletion: invoice_clerk, finance_supervisor, admin.
- Audit logs retained 7 years (reset script no longer deletes them).
- Handwritten total/photo workflow is not used.

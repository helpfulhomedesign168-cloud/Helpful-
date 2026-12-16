ALTER TABLE work_orders
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES public.users(id);

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS is_final boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS collection_source text;

UPDATE work_orders w
SET closed_at = COALESCE(w.completed_at, w.updated_at),
    closed_by = w.cs_owner_id
FROM invoices i
WHERE i.id = w.invoice_id
  AND w.status = 'completed'
  AND i.valid_paid_cents >= i.total_cents
  AND w.closed_at IS NULL;

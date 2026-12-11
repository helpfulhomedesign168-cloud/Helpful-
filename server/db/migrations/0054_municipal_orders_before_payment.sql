ALTER TABLE municipal_orders ALTER COLUMN work_order_id DROP NOT NULL;

INSERT INTO municipal_orders (number, invoice_id, work_order_id, status)
SELECT i.number || 'B', i.id, w.id, 'active'
FROM invoices i
LEFT JOIN work_orders w ON w.invoice_id = i.id
WHERE i.categories @> '["grant-80k"]'::jsonb
  AND NOT EXISTS (SELECT 1 FROM municipal_orders m WHERE m.invoice_id = i.id)
ON CONFLICT (invoice_id) DO NOTHING;

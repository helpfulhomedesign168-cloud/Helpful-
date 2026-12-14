UPDATE work_orders w
SET
  cs_owner_id = joe.id,
  status = CASE WHEN w.status = 'unassigned' THEN 'assigned' ELSE w.status END,
  updated_at = now()
FROM invoices i
JOIN users joe ON lower(joe.email) = 'joe@helpfulhomedesign.com.hk'
WHERE w.invoice_id = i.id
  AND i.categories = '["group-buy"]'::jsonb
  AND w.status <> 'completed';

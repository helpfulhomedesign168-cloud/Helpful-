ALTER TABLE municipal_orders
  ADD COLUMN IF NOT EXISTS customer_contact_name text,
  ADD COLUMN IF NOT EXISTS customer_contact_phone text;

UPDATE municipal_orders m
SET customer_contact_name = c.contact_name,
    customer_contact_phone = c.contact_phone
FROM invoices i
JOIN customers c ON c.id = i.customer_id
WHERE m.invoice_id = i.id
  AND (m.customer_contact_name IS NULL OR m.customer_contact_phone IS NULL);

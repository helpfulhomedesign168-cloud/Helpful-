ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS contact_name text,
  ADD COLUMN IF NOT EXISTS contact_phone text;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS invoice_date date;

UPDATE invoices
SET invoice_date = (created_at AT TIME ZONE 'Asia/Hong_Kong')::date
WHERE invoice_date IS NULL;

ALTER TABLE invoices ALTER COLUMN invoice_date SET NOT NULL;

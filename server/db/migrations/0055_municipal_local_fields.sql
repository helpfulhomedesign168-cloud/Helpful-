ALTER TABLE municipal_orders
  ADD COLUMN IF NOT EXISTS discount_cents integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS sales_name text,
  ADD COLUMN IF NOT EXISTS supervisor_name text,
  ADD COLUMN IF NOT EXISTS team text,
  ADD COLUMN IF NOT EXISTS customer_name text,
  ADD COLUMN IF NOT EXISTS customer_phone text,
  ADD COLUMN IF NOT EXISTS customer_whatsapp text,
  ADD COLUMN IF NOT EXISTS customer_address text,
  ADD COLUMN IF NOT EXISTS customer_district text;

UPDATE municipal_orders m
SET
  notes = COALESCE(m.notes, i.notes),
  sales_name = COALESCE(m.sales_name, i.sales_name),
  supervisor_name = COALESCE(m.supervisor_name, i.supervisor_name),
  team = COALESCE(m.team, i.team),
  customer_name = COALESCE(m.customer_name, c.name),
  customer_phone = COALESCE(m.customer_phone, c.phone),
  customer_whatsapp = COALESCE(m.customer_whatsapp, c.whatsapp),
  customer_address = COALESCE(m.customer_address, c.address),
  customer_district = COALESCE(m.customer_district, c.district)
FROM invoices i
JOIN customers c ON c.id = i.customer_id
WHERE m.invoice_id = i.id;

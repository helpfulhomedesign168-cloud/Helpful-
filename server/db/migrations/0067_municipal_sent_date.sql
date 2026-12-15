ALTER TABLE municipal_orders
  ADD COLUMN IF NOT EXISTS sent_date date;

UPDATE municipal_orders
SET sent_date = (updated_at AT TIME ZONE 'Asia/Hong_Kong')::date
WHERE sent = true AND sent_date IS NULL;

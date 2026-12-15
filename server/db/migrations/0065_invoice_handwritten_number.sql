ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS handwritten_number text;

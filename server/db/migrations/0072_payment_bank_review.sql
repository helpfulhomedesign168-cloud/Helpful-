ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS bank_reference text,
  ADD COLUMN IF NOT EXISTS bank_checked_at date,
  ADD COLUMN IF NOT EXISTS validation_notes text;

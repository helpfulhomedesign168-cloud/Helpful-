ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS sale_commission_eligible boolean NOT NULL DEFAULT true;

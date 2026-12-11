ALTER TABLE work_order_assignments
  ADD COLUMN IF NOT EXISTS fee_mode text NOT NULL DEFAULT 'custom',
  ADD COLUMN IF NOT EXISTS project_commission_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS project_commission_cents integer NOT NULL DEFAULT 0;

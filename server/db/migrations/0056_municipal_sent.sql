ALTER TABLE municipal_orders
  ADD COLUMN IF NOT EXISTS sent boolean NOT NULL DEFAULT false;

ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "idempotency_hash" text;

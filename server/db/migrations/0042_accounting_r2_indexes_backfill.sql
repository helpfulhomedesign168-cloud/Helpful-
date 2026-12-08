CREATE INDEX IF NOT EXISTS "payments_status_paid_at_idx" ON "payments" ("status", "paid_at");
CREATE INDEX IF NOT EXISTS "cancellation_cases_status_completed_at_idx" ON "cancellation_cases" ("status", "completed_at");
CREATE INDEX IF NOT EXISTS "invoices_status_created_at_idx" ON "invoices" ("status", "created_at");

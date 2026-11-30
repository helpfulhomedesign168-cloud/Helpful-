ALTER TABLE "payments" ADD COLUMN "idempotency_hash" text;--> statement-breakpoint
ALTER TABLE "invoices" DROP COLUMN "idempotency_hash";
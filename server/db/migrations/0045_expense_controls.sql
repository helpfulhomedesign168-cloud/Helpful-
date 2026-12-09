ALTER TABLE "expenses" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "idempotency_key" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "idempotency_hash" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "voided_by" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "void_reason" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commission_payouts_active_period_basis_unique" ON "commission_payouts" USING btree ("period","basis") WHERE "commission_payouts"."status" in ('draft', 'approved', 'paid');--> statement-breakpoint
CREATE INDEX "expenses_voided_paid_at_idx" ON "expenses" USING btree ("voided_at","paid_at");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_idempotency_key_unique" UNIQUE("idempotency_key");
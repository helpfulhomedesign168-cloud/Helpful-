ALTER TABLE "invoices" ADD COLUMN "price_adjustment_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "price_adjustment_reason" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "price_adjusted_by" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "price_adjusted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_price_adjusted_by_users_id_fk" FOREIGN KEY ("price_adjusted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
CREATE TABLE "invoice_number_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" text NOT NULL,
	"prefix" text NOT NULL,
	"year" text NOT NULL,
	"sequence" integer NOT NULL,
	"invoice_date" text NOT NULL,
	"sales_name" text,
	"supervisor_name" text,
	"status" text DEFAULT 'reserved' NOT NULL,
	"consumed_invoice_id" uuid,
	"idempotency_key" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_number_reservations_number_unique" UNIQUE("number"),
	CONSTRAINT "invoice_number_reservations_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "invoice_number_reservations" ADD CONSTRAINT "invoice_number_reservations_consumed_invoice_id_invoices_id_fk" FOREIGN KEY ("consumed_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_number_reservations" ADD CONSTRAINT "invoice_number_reservations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_number_reservations_status_idx" ON "invoice_number_reservations" USING btree ("status","created_at");
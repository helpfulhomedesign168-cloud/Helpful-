CREATE TYPE "public"."ap_vendor_type" AS ENUM('contractor', 'supplier', 'commission', 'other');--> statement-breakpoint
CREATE TABLE "ap_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vendor_type" "ap_vendor_type" NOT NULL,
	"vendor_name" text NOT NULL,
	"description" text NOT NULL,
	"bill_number" text,
	"bill_date" date NOT NULL,
	"due_date" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"paid_cents" integer DEFAULT 0 NOT NULL,
	"paid_at" date,
	"payment_reference" text,
	"notes" text,
	"voided_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ap_bills" ADD CONSTRAINT "ap_bills_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ap_bills_due_date_idx" ON "ap_bills" USING btree ("due_date");
CREATE TYPE "public"."commission_basis" AS ENUM('invoice', 'collected');--> statement-breakpoint
CREATE TYPE "public"."commission_entry_status" AS ENUM('accrued', 'payable', 'paid', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."commission_payout_status" AS ENUM('draft', 'approved', 'paid', 'cancelled');--> statement-breakpoint
CREATE TABLE "commission_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payout_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"beneficiary_name" text NOT NULL,
	"role" text NOT NULL,
	"rate" numeric(6, 4) NOT NULL,
	"base_cents" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"reversal_cents" integer DEFAULT 0 NOT NULL,
	"net_commission_cents" integer NOT NULL,
	"status" "commission_entry_status" DEFAULT 'accrued' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commission_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period" text NOT NULL,
	"basis" "commission_basis" NOT NULL,
	"status" "commission_payout_status" DEFAULT 'draft' NOT NULL,
	"total_commission_cents" integer DEFAULT 0 NOT NULL,
	"total_reversal_cents" integer DEFAULT 0 NOT NULL,
	"total_net_cents" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_payout_id_commission_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."commission_payouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "commission_entries_payout_invoice_beneficiary_unique" ON "commission_entries" USING btree ("payout_id","invoice_id","beneficiary_name","role");--> statement-breakpoint
CREATE INDEX "commission_entries_payout_idx" ON "commission_entries" USING btree ("payout_id");--> statement-breakpoint
CREATE INDEX "commission_payouts_period_basis_idx" ON "commission_payouts" USING btree ("period","basis");
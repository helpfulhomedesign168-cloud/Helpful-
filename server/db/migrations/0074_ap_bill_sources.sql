ALTER TABLE "ap_bills" ADD COLUMN "source_type" text;--> statement-breakpoint
ALTER TABLE "ap_bills" ADD COLUMN "source_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "ap_bills_source_unique" ON "ap_bills" USING btree ("source_type","source_id") WHERE "ap_bills"."source_id" is not null;
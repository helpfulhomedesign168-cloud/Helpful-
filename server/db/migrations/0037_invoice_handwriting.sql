ALTER TABLE "invoices" ADD COLUMN "handwritten_total_cents" integer;
ALTER TABLE "invoices" ADD COLUMN "handwritten_proof_file_id" uuid;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_handwritten_proof_file_id_files_id_fk" FOREIGN KEY ("handwritten_proof_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;

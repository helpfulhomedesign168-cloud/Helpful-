ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "handwritten_total_cents" integer;
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "handwritten_proof_file_id" uuid;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_handwritten_proof_file_id_files_id_fk'
  ) THEN
    ALTER TABLE "invoices"
      ADD CONSTRAINT "invoices_handwritten_proof_file_id_files_id_fk"
      FOREIGN KEY ("handwritten_proof_file_id")
      REFERENCES "public"."files"("id")
      ON DELETE set null ON UPDATE no action;
  END IF;
END $$;

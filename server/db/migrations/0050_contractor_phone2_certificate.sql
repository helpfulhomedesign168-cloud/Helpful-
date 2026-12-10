ALTER TABLE contractors
  ADD COLUMN IF NOT EXISTS phone2 text,
  ADD COLUMN IF NOT EXISTS worker_certificate_file_id uuid REFERENCES files(id) ON DELETE SET NULL;

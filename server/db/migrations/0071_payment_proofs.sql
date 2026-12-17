CREATE TABLE IF NOT EXISTS payment_proofs (
  payment_id uuid NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (payment_id, file_id)
);
CREATE INDEX IF NOT EXISTS payment_proofs_payment_idx ON payment_proofs(payment_id);

INSERT INTO payment_proofs (payment_id, file_id)
SELECT id, proof_file_id
FROM payments
WHERE proof_file_id IS NOT NULL
ON CONFLICT DO NOTHING;

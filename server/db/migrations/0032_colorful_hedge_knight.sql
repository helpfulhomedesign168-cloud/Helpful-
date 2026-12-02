ALTER TABLE "invoice_lines" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "invoice_lines" AS target
SET "sort_order" = source.rn
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "version_id" ORDER BY "id")::int - 1 AS rn
  FROM "invoice_lines"
) AS source
WHERE target."id" = source."id";

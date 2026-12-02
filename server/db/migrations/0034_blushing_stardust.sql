ALTER TABLE "municipal_order_lines" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "municipal_order_lines" AS target
SET "sort_order" = source.rn
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "municipal_order_id" ORDER BY "id")::int - 1 AS rn
  FROM "municipal_order_lines"
) AS source
WHERE target."id" = source."id";
--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_lines_version_sort_unique" ON "invoice_lines" USING btree ("version_id","sort_order");
--> statement-breakpoint
CREATE UNIQUE INDEX "municipal_order_lines_order_sort_unique" ON "municipal_order_lines" USING btree ("municipal_order_id","sort_order");

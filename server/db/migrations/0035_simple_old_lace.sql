ALTER TABLE "service_categories" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "services"
SET "sort_order" = COALESCE(NULLIF(substring("code" from '([0-9]+)$'), '')::int, 0);
--> statement-breakpoint
UPDATE "service_categories" SET "sort_order" = CASE "name"
  WHEN '清拆' THEN 1
  WHEN '水喉' THEN 2
  WHEN '電力' THEN 3
  WHEN '泥水' THEN 4
  WHEN '油漆' THEN 5
  WHEN '產品' THEN 6
  WHEN '木工' THEN 7
  WHEN '安裝' THEN 8
  WHEN '鋁器' THEN 9
  WHEN '防滑' THEN 10
  WHEN '防水' THEN 11
  WHEN '其他' THEN 12
  ELSE 99 END;

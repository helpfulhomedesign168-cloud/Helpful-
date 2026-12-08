INSERT INTO "service_categories" ("name", "sort_order") VALUES ('自訂', 1)
ON CONFLICT ("name") DO UPDATE SET "sort_order" = 1;
UPDATE "service_categories" SET "sort_order" = CASE "name"
  WHEN '自訂' THEN 1
  WHEN '團購' THEN 2
  WHEN '清拆' THEN 3
  WHEN '水喉' THEN 4
  WHEN '電力' THEN 5
  WHEN '泥水' THEN 6
  WHEN '油漆' THEN 7
  WHEN '產品' THEN 8
  WHEN '木工' THEN 9
  WHEN '安裝' THEN 10
  WHEN '鋁器' THEN 11
  WHEN '防滑' THEN 12
  WHEN '防水' THEN 13
  WHEN '其他' THEN 14
  ELSE "sort_order"
END;

-- Convert all remaining per-unit services to per-item pricing.
-- Price becomes old unit price × old minimum quantity (when one was set).
WITH converted AS (
  SELECT id,
         unit AS legacy_unit,
         price_cents AS legacy_price_cents,
         coalesce((metadata->>'minQty')::numeric, 0) AS legacy_min_qty,
         coalesce((metadata->>'minAmount')::numeric, 0) AS legacy_min_amount,
         round(price_cents * CASE WHEN coalesce((metadata->>'minQty')::numeric, 0) > 0
                                  THEN (metadata->>'minQty')::numeric ELSE 1 END)::bigint AS new_price_cents
  FROM services
  WHERE unit <> '項'
)
UPDATE services s
SET unit = '項',
    price_cents = c.new_price_cents::integer,
    measure = 'quantity',
    metadata = jsonb_set(
      jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              jsonb_set(
                jsonb_set(coalesce(s.metadata, '{}'::jsonb), '{unit}', to_jsonb('項'::text), true),
                '{measure}', to_jsonb('quantity'::text), true
              ),
              '{price}', to_jsonb(c.new_price_cents::numeric / 100), true
            ),
            '{minQty}', to_jsonb(0), true
          ),
          '{minAmount}', to_jsonb(greatest(c.legacy_min_amount, CASE WHEN c.legacy_min_qty > 0 THEN c.new_price_cents::numeric / 100 ELSE 0 END)), true
        ),
        '{legacyUnit}', to_jsonb(c.legacy_unit), true
      ),
      '{legacyMinQty}', to_jsonb(c.legacy_min_qty), true
    ),
    updated_at = now()
FROM converted c
WHERE s.id = c.id;

-- All catalog items now use item quantity; legacy area/length is no longer used.
UPDATE services
SET measure = 'quantity',
    metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{measure}', to_jsonb('quantity'::text), true)
WHERE measure <> 'quantity' OR coalesce(metadata->>'measure', '') <> 'quantity';

-- Existing documents use 項 for quantity display too.
UPDATE invoice_lines SET unit = '項' WHERE unit <> '項';
UPDATE municipal_order_lines SET unit = '項' WHERE unit <> '項';

-- Move all existing dimension-based catalogue items to manual quantity × unit price.
UPDATE services
SET measure = 'quantity',
    metadata = jsonb_set(coalesce(metadata, '{}'::jsonb), '{measure}', to_jsonb('quantity'::text), true),
    updated_at = now()
WHERE measure IN ('area', 'length');

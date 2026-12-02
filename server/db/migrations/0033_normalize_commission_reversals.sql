UPDATE "cancellation_cases"
SET "commission_reversals" = (
  SELECT coalesce(
    jsonb_agg(
      CASE
        WHEN elem ? 'amount' AND NOT (elem ? 'amountCents')
          THEN elem || jsonb_build_object('amountCents', round((elem ->> 'amount')::numeric * 100)::int)
        ELSE elem
      END
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements("commission_reversals") AS elem
)
WHERE jsonb_typeof("commission_reversals") = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements("commission_reversals") AS elem
    WHERE elem ? 'amount' AND NOT (elem ? 'amountCents')
  );

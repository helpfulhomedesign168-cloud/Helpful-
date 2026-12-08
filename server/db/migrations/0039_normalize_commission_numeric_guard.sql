UPDATE "cancellation_cases"
SET "commission_reversals" = CASE
  WHEN jsonb_typeof("commission_reversals") = 'array' THEN (
    SELECT coalesce(
      jsonb_agg(
        CASE
          WHEN jsonb_typeof(elem->'amount') = 'number' AND NOT (elem ? 'amountCents')
            THEN elem || jsonb_build_object('amountCents', round((elem ->> 'amount')::numeric * 100)::int)
          ELSE elem
        END
        ORDER BY ordinality
      ),
      '[]'::jsonb
    )
    FROM jsonb_array_elements("commission_reversals") WITH ORDINALITY AS item(elem, ordinality)
  )
  ELSE "commission_reversals"
END
WHERE jsonb_typeof("commission_reversals") = 'array'
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements("commission_reversals") AS elem
    WHERE jsonb_typeof(elem->'amount') = 'number' AND NOT (elem ? 'amountCents')
  );

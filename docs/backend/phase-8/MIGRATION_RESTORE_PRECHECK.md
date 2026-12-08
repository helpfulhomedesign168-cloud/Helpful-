# Migration / restore preflight

## Legacy commission reversals (0033/0039)

An old backup may contain non-numeric `commission_reversals[].amount`. 0033 (already applied to production) runs before 0039 and can abort on such rows. Before restoring an old database into a fresh environment, inspect and clean those values:

```sql
select id, commission_reversals
from cancellation_cases
where jsonb_typeof(commission_reversals) = 'array'
  and exists (
    select 1 from jsonb_array_elements(commission_reversals) elem
    where elem ? 'amount'
      and jsonb_typeof(elem->'amount') <> 'number'
  );
```

Quarantine or null the malformed `amount` values before running `db:migrate`. Do not rewrite an already-applied migration.

## PII backups

`backups/` is gitignored. Reset backups contain customer, payment and bank data; move them to encrypted, access-controlled storage and delete local copies after verification.

## Reset execution

`resetTransactions.ts --execute` refuses `DATABASE_URL` unless `TEST_DATABASE_URL` or `--allow-production` is supplied. Storage cleanup runs before DB deletion and aborts on failure.

import "dotenv/config";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
try {
  const [table] = await sql`select to_regclass('public.commission_payouts') as name`;
  if (!table?.name) {
    console.log("commission_payouts table does not exist yet; fresh database preflight passed");
    process.exitCode = 0;
  } else {
  const [column] = await sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'commission_payouts'
        and column_name = 'adjustment_of_id'
    ) as has_adjustment_column
  `;
  const duplicates = column?.has_adjustment_column
    ? await sql`
      select period, basis, count(*)::int as active_count,
        array_agg(id) as payout_ids
      from commission_payouts
      where status in ('draft', 'approved', 'paid')
        and adjustment_of_id is null
      group by period, basis
      having count(*) > 1
    `
    : await sql`
      select period, basis, count(*)::int as active_count,
        array_agg(id) as payout_ids
      from commission_payouts
      where status in ('draft', 'approved', 'paid')
      group by period, basis
      having count(*) > 1
    `;
  console.log("duplicate active payouts", duplicates);
  if (duplicates.length > 0) process.exitCode = 1;
  }
} finally {
  await sql.end({ timeout: 2 });
}

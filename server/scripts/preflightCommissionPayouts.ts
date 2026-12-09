import "dotenv/config";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
try {
  const [table] = await sql`select to_regclass('public.commission_payouts') as name`;
  if (!table?.name) {
    console.log("commission_payouts table does not exist yet; fresh database preflight passed");
    process.exitCode = 0;
  } else {
  const duplicates = await sql`
    select period, basis, count(*)::int as active_count,
      array_agg(id) as payout_ids
    from commission_payouts
    where status in ('draft', 'approved', 'paid')
      and adjustment_of_id is null
    group by period, basis
    having count(*) > 1
  `;
  console.log("duplicate active payouts", duplicates);
  if (duplicates.length > 0) process.exitCode = 1;
  }
} finally {
  await sql.end({ timeout: 2 });
}

import "dotenv/config";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
try {
  const rows = await sql`
    select id, amount_cents, paid_at, reference, created_at
    from expenses
    where category = 'commission'
      and commission_payout_id is null
      and voided_at is null
    order by paid_at, created_at
  `;
  console.log("legacy manual commission expenses", rows);
  if (rows.length > 0) process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 });
}

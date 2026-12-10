import "dotenv/config";
import postgres from "postgres";
import { matchLegacyCommissionExpenses } from "../legacyCommissionReconcile";

const apply = process.argv.includes("--apply");
const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
try {
  const [admin] = apply
    ? await sql<Array<{ id: string }>>`select id from users where role = 'admin' and active = true order by created_at limit 1`
    : [];
  if (apply && !admin) throw new Error("No active admin user available for voided_by/audit");
  const legacy = await sql<Array<{ id: string; amount_cents: number; paid_at: string; reference: string | null }>>`
    select id, amount_cents, paid_at::text, reference
    from expenses
    where category = 'commission'
      and commission_payout_id is null
      and voided_at is null
    order by paid_at, created_at
  `;
  const auto = await sql<Array<{ id: string; amount_cents: number; paid_at: string; reference: string | null; commission_payout_id: string }>>`
    select id, amount_cents, paid_at::text, reference, commission_payout_id
    from expenses
    where category = 'commission'
      and commission_payout_id is not null
      and voided_at is null
    order by paid_at, created_at
  `;
  const matches = matchLegacyCommissionExpenses(
    legacy.map((row) => ({ id: row.id, amountCents: Number(row.amount_cents), paidAt: row.paid_at, reference: row.reference })),
    auto.map((row) => ({ id: row.id, amountCents: Number(row.amount_cents), paidAt: row.paid_at, reference: row.reference, commissionPayoutId: row.commission_payout_id })),
  );
  console.log("legacy commission reconcile", { apply, total: matches.length, matched: matches.filter((item) => item.auto).length });
  for (const match of matches) {
    console.log(match.auto ? `MATCH ${match.legacy.id} -> ${match.auto.id}` : `${match.ambiguous ? "AMBIGUOUS" : "UNMATCHED"} ${match.legacy.id} ${match.legacy.amountCents}`);
    if (apply && match.auto) {
      await sql.begin(async (tx) => {
        await tx`
          update expenses
          set voided_at = now(), voided_by = ${admin!.id}, void_reason = ${"Reconciled to auto commission expense " + match.auto!.id}, updated_at = now()
          where id = ${match.legacy.id} and voided_at is null
        `;
        await tx`
          insert into audit_logs(actor_id, action, entity_type, entity_id, after)
          values (${admin!.id}, 'legacy_commission_expense_voided', 'expense', ${match.legacy.id},
            ${sql.json({ matchedExpenseId: match.auto!.id, amountCents: match.legacy.amountCents })})
        `;
      });
    }
  }
  if (!apply) console.log("dry-run only; rerun with --apply to void matched legacy rows");
  if (matches.some((match) => !match.auto)) process.exitCode = 2;
} finally {
  await sql.end({ timeout: 2 });
}

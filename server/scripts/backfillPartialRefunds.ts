import "dotenv/config";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });

const exceptions = await sql`
  select * from (
    select i.id, i.number, i.status, i.valid_paid_cents,
      coalesce(sum(c.refund_amount_cents), 0)::int as refunded_cents
    from invoices i
    join cancellation_cases c on c.invoice_id = i.id and c.status = 'completed'
    where i.status <> 'voided'
    group by i.id
  ) refunds
  where refunds.valid_paid_cents = 0 or refunds.refunded_cents > refunds.valid_paid_cents
`;
console.log("refund data exceptions", exceptions);

const updated = await sql`
  update invoices i
  set status = case
      when refunds.refunded_cents >= i.valid_paid_cents then 'refunded'::invoice_status
      else 'partially_refunded'::invoice_status
    end,
    updated_at = now()
  from (
    select invoice_id, coalesce(sum(refund_amount_cents), 0)::int as refunded_cents
    from cancellation_cases
    where status = 'completed'
    group by invoice_id
  ) refunds
  where i.id = refunds.invoice_id
    and i.status <> 'voided'
    and i.valid_paid_cents > 0
    and refunds.refunded_cents > 0
  returning i.id, i.status
`;
console.log("refund statuses updated", updated.length);
await sql.end({ timeout: 2 });

import { and, eq, sql } from "drizzle-orm";
import type { getDb } from "./db/client";
import { cancellationCases, invoices, users } from "./db/schema";
import { commissionRates, normalizeCommissionReversals } from "./commission";

type Db = ReturnType<typeof getDb>;

export type CommissionBasis = "invoice" | "collected";
export type CommissionLedgerRow = {
  invoiceId: string;
  invoiceNumber: string;
  beneficiaryName: string;
  role: "sales" | "supervisor" | "head";
  rate: number;
  baseCents: number;
  commissionCents: number;
  reversalCents: number;
  netCommissionCents: number;
};

export async function commissionRowsForMonth(
  db: Db,
  month: string,
  basis: CommissionBasis,
) {
  const invoiceRows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      totalCents: invoices.totalCents,
      validPaidCents: invoices.validPaidCents,
      salesName: invoices.salesName,
      supervisorName: invoices.supervisorName,
      team: invoices.team,
      discountRate: invoices.discountRate,
      status: invoices.status,
    })
    .from(invoices)
    .where(sql`to_char(${invoices.createdAt} AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') = ${month}`);
  const refundRows = await db
    .select({
      invoiceId: cancellationCases.invoiceId,
      refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::int`,
    })
    .from(cancellationCases)
    .where(eq(cancellationCases.status, "completed"))
    .groupBy(cancellationCases.invoiceId);
  const refundByInvoice = new Map(refundRows.map((row) => [row.invoiceId, Number(row.refundedCents)]));
  const reversalRows = await db
    .select({ invoiceId: cancellationCases.invoiceId, commissionReversals: cancellationCases.commissionReversals })
    .from(cancellationCases)
    .where(eq(cancellationCases.status, "completed"));
  const reversalsByInvoice = new Map<string, Map<string, number>>();
  let dataQualityWarning = false;
  for (const row of reversalRows) {
    const map = new Map<string, number>();
    for (const item of normalizeCommissionReversals(row.commissionReversals)) {
      const name = typeof item.actorName === "string" ? item.actorName.trim() : "";
      const role = typeof item.role === "string" ? item.role : null;
      const amount = typeof item.amountCents === "number"
        ? item.amountCents
        : typeof item.amount === "number"
          ? Math.round(item.amount * 100)
          : NaN;
      if (!name || !Number.isFinite(amount)) {
        dataQualityWarning = true;
        continue;
      }
      // Legacy reversals had no role. Keep them in a legacy key so they
      // cannot be applied to every role for the same person.
      const key = role ? `${role}|${name}` : `legacy|${name}`;
      map.set(key, (map.get(key) ?? 0) + amount);
    }
    reversalsByInvoice.set(row.invoiceId, map);
  }
  const [head] = await db
    .select({ name: users.name })
    .from(users)
    .where(and(eq(users.role, "head"), eq(users.active, true)))
    .limit(1);
  const rows = invoiceRows
    .filter((invoice) => invoice.status !== "voided")
    .flatMap((invoice) => {
      const rates = commissionRates(invoice);
      const refundedCents = refundByInvoice.get(invoice.id) ?? 0;
      const netCollectedCents = Math.max(0, invoice.validPaidCents - refundedCents);
      const baseCents = basis === "invoice" ? invoice.totalCents : netCollectedCents;
      const reversalMap = reversalsByInvoice.get(invoice.id) ?? new Map<string, number>();
      return [
        { role: "sales" as const, name: invoice.salesName, rate: rates.sales },
        { role: "supervisor" as const, name: invoice.supervisorName, rate: rates.supervisor },
        { role: "head" as const, name: rates.head > 0 ? head?.name ?? null : null, rate: rates.head },
      ]
        .filter((item) => Boolean(item.name?.trim()) && item.rate > 0)
        .map((item) => {
          const commissionCents = Math.round(baseCents * item.rate);
          // Collected basis already uses net collected; subtracting the refund
          // reversal again would double-count the clawback.
          const name = item.name!.trim();
          const exactReversal = reversalMap.get(`${item.role}|${name}`) ?? 0;
          const legacyReversal = item.role === "sales" ? reversalMap.get(`legacy|${name}`) ?? 0 : 0;
          const reversalCents = basis === "collected" ? 0 : exactReversal + legacyReversal;
          return {
            invoiceId: invoice.id,
            invoiceNumber: invoice.number,
            beneficiaryName: item.name!.trim(),
            role: item.role,
            rate: item.rate,
            baseCents,
            commissionCents,
            reversalCents,
            netCommissionCents: commissionCents - reversalCents,
          };
        });
    });
  return { rows, dataQualityWarning };
}

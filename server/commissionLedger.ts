import { and, eq, sql } from "drizzle-orm";
import type { getDb } from "./db/client";
import { cancellationCases, invoices, users } from "./db/schema";
import { saleCommissionExclusionsByInvoice } from "./commissionBase";
import { commissionRates, normalizeCommissionReversals } from "./commission";
import { allocateCommissionReversals, type CommissionReversalInput } from "./commissionReversal";

type Db = ReturnType<typeof getDb>;

export type CommissionBasis = "invoice" | "collected";

export class UnallocatedReversalError extends Error {
  code = "UNALLOCATED_REVERSAL";
  constructor(public amountCents: number, public invoiceIds: string[]) {
    super(`有 HK$${(amountCents / 100).toFixed(2)} 佣金 reversal 未能分配。`);
  }
}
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
      saleCommissionEligible: invoices.saleCommissionEligible,
      status: invoices.status,
    })
    .from(invoices)
    .where(sql`to_char(${invoices.createdAt} AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') = ${month}`);
  const refundRows = await db
    .select({
      invoiceId: cancellationCases.invoiceId,
      refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::bigint`,
    })
    .from(cancellationCases)
    .where(eq(cancellationCases.status, "completed"))
    .groupBy(cancellationCases.invoiceId);
  const refundByInvoice = new Map(refundRows.map((row) => [row.invoiceId, Number(row.refundedCents)]));
  const reversalRows = await db
    .select({ invoiceId: cancellationCases.invoiceId, commissionReversals: cancellationCases.commissionReversals })
    .from(cancellationCases)
    .where(eq(cancellationCases.status, "completed"));
  const reversalsByInvoice = new Map<string, CommissionReversalInput[]>();
  let dataQualityWarning = false;
  let unallocatedReversalCents = 0;
  const unallocatedInvoiceIds = new Set<string>();
  for (const row of reversalRows) {
    const entries: CommissionReversalInput[] = [];
    for (const item of normalizeCommissionReversals(row.commissionReversals)) {
      const name = typeof item.actorName === "string" ? item.actorName.trim() : "";
      const role = typeof item.role === "string" ? item.role : null;
      const amountCents = typeof item.amountCents === "number"
        ? item.amountCents
        : typeof item.amount === "number"
          ? Math.round(item.amount * 100)
          : NaN;
      if (!name || !Number.isFinite(amountCents)) {
        dataQualityWarning = true;
        continue;
      }
      entries.push({ name, role, amountCents });
    }
    reversalsByInvoice.set(row.invoiceId, entries);
  }
  const saleExclusions = await saleCommissionExclusionsByInvoice(db);
  const [head] = await db
    .select({ name: users.name })
    .from(users)
    .where(and(eq(users.role, "supervisor"), eq(users.team, "A"), eq(users.active, true)))
    .limit(1);
  const rows = invoiceRows
    .filter((invoice) => invoice.status !== "voided")
    .flatMap((invoice) => {
      const rates = commissionRates(invoice);
      const refundedCents = refundByInvoice.get(invoice.id) ?? 0;
      const netCollectedCents = Math.max(0, invoice.validPaidCents - refundedCents);
      const baseCents = basis === "invoice" ? invoice.totalCents : netCollectedCents;
      const saleBaseCents = invoice.saleCommissionEligible
        ? Math.max(0, baseCents - (saleExclusions.get(invoice.id) ?? 0))
        : 0;
      const eligible = invoice.saleCommissionEligible;
      const roleItems = [
        { role: "sales" as const, name: invoice.salesName, rate: eligible ? rates.sales : 0, baseCents: saleBaseCents },
        { role: "supervisor" as const, name: invoice.supervisorName, rate: eligible ? rates.supervisor : 0, baseCents: saleBaseCents },
        { role: "head" as const, name: eligible && rates.head > 0 ? head?.name ?? null : null, rate: eligible ? rates.head : 0, baseCents: saleBaseCents },
      ]
        .filter((item) => Boolean(item.name?.trim()) && item.rate > 0)
        .map((item) => ({
          ...item,
          name: item.name!.trim(),
          commissionCents: Math.round(item.baseCents * item.rate),
        }));
      const allocation = basis === "collected"
        ? null
        : allocateCommissionReversals(
            reversalsByInvoice.get(invoice.id) ?? [],
            roleItems.map((item) => ({ role: item.role, name: item.name, commissionCents: item.commissionCents })),
          );
      if (allocation?.warningCount) dataQualityWarning = true;
      if (allocation && allocation.unallocatedCents > 0) {
        unallocatedReversalCents += allocation.unallocatedCents;
        unallocatedInvoiceIds.add(invoice.id);
      }
      return roleItems.map((item) => {
        // Collected basis already uses net collected; subtracting the refund
        // reversal again would double-count the clawback.
        const reversalCents = basis === "collected" ? 0 : allocation!.allocations.get(`${item.role}|${item.name}`) ?? 0;
        return {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          beneficiaryName: item.name,
          role: item.role,
          rate: item.rate,
          baseCents: item.baseCents,
          commissionCents: item.commissionCents,
          reversalCents,
          netCommissionCents: item.commissionCents - reversalCents,
        };
      });
    });
  return { rows, dataQualityWarning, unallocatedReversalCents, unallocatedInvoiceIds: [...unallocatedInvoiceIds] };
}

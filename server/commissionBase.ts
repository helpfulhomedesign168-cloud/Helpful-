import { and, eq, sql } from "drizzle-orm";
import type { getDb } from "./db/client";
import { invoiceLines, invoiceVersions, invoices } from "./db/schema";

type Db = ReturnType<typeof getDb>;

/** Amounts added after the sale by CS; excluded from Sale commission only. */
export async function saleCommissionExclusionsByInvoice(db: Db) {
  const rows = await db
    .select({
      invoiceId: invoiceVersions.invoiceId,
      excludedCents: sql<number>`coalesce(sum(${invoiceLines.amountCents}), 0)::bigint`,
    })
    .from(invoiceLines)
    .innerJoin(invoiceVersions, eq(invoiceLines.versionId, invoiceVersions.id))
    .innerJoin(invoices, eq(invoiceVersions.invoiceId, invoices.id))
    .where(and(
      eq(invoiceVersions.versionNo, invoices.currentVersion),
      sql`${invoiceLines.metadata}->>'commissionExcludedForSales' = 'true'`,
    ))
    .groupBy(invoiceVersions.invoiceId);
  return new Map(rows.map((row) => [row.invoiceId, Number(row.excludedCents)]));
}

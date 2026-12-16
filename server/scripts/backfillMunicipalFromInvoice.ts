import "dotenv/config";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { invoices, municipalOrders } from "../db/schema";
import { ensureMunicipalOrder } from "../municipalOrder";

/** One-time/backfill helper: Invoice -> municipal order (one-way, invoice is source of truth). */
const db = getDb();
const rows = await db
  .select({
    municipalId: municipalOrders.id,
    municipalNumber: municipalOrders.number,
    invoiceId: invoices.id,
    invoiceNumber: invoices.number,
    categories: invoices.categories,
    workOrderId: municipalOrders.workOrderId,
  })
  .from(municipalOrders)
  .innerJoin(invoices, eq(municipalOrders.invoiceId, invoices.id));

const updated: string[] = [];
const skipped: string[] = [];
await db.transaction(async (tx) => {
  for (const row of rows) {
    if (!row.categories.includes("grant-80k")) {
      skipped.push(row.municipalNumber);
      continue;
    }
    await ensureMunicipalOrder(
      tx,
      { id: row.invoiceId, number: row.invoiceNumber, categories: row.categories },
      row.workOrderId,
      { syncLines: true },
    );
    updated.push(row.municipalNumber);
  }
});
console.log(JSON.stringify({ updated, skipped }, null, 2));
process.exit(0);

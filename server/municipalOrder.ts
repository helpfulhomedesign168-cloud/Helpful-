import { eq } from "drizzle-orm";
import { municipalOrders } from "./db/schema";

type Tx = any;

/** A grant invoice gets its municipal quotation immediately, before payment/work order. */
export async function ensureMunicipalOrder(
  tx: Tx,
  invoice: { id: string; number: string; categories: string[] },
  workOrderId?: string | null,
) {
  if (!invoice.categories.includes("grant-80k")) return null;
  const [existing] = await tx
    .select({ id: municipalOrders.id, workOrderId: municipalOrders.workOrderId })
    .from(municipalOrders)
    .where(eq(municipalOrders.invoiceId, invoice.id))
    .limit(1);
  if (existing) {
    if (workOrderId && !existing.workOrderId) {
      await tx.update(municipalOrders)
        .set({ workOrderId, updatedAt: new Date() })
        .where(eq(municipalOrders.id, existing.id));
    }
    return existing.id as string;
  }
  const [created] = await tx
    .insert(municipalOrders)
    .values({
      number: `${invoice.number}B`,
      invoiceId: invoice.id,
      workOrderId: workOrderId ?? null,
      status: "active",
    })
    .onConflictDoNothing({ target: municipalOrders.invoiceId })
    .returning({ id: municipalOrders.id });
  return created?.id ?? null;
}

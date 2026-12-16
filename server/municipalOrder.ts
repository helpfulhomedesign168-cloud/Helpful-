import { and, asc, eq } from "drizzle-orm";
import { customers, invoiceLines, invoiceVersions, invoices, municipalOrderLines, municipalOrders } from "./db/schema";

type Tx = any;

async function copyInvoiceLinesToMunicipal(tx: Tx, invoiceId: string, municipalOrderId: string, replace = false) {
  const [invoice] = await tx
    .select({ currentVersion: invoices.currentVersion })
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!invoice) return;
  const [version] = await tx
    .select({ id: invoiceVersions.id })
    .from(invoiceVersions)
    .where(and(
      eq(invoiceVersions.invoiceId, invoiceId),
      eq(invoiceVersions.versionNo, invoice.currentVersion),
    ))
    .limit(1);
  const versionId = version?.id;
  if (!versionId) return;
  const existing = await tx
    .select({ id: municipalOrderLines.id })
    .from(municipalOrderLines)
    .where(eq(municipalOrderLines.municipalOrderId, municipalOrderId))
    .limit(1);
  if (existing.length && !replace) return;
  if (existing.length) {
    await tx.delete(municipalOrderLines).where(eq(municipalOrderLines.municipalOrderId, municipalOrderId));
  }
  const lines = await tx
    .select()
    .from(invoiceLines)
    .where(eq(invoiceLines.versionId, versionId))
    .orderBy(asc(invoiceLines.sortOrder), asc(invoiceLines.id));
  if (!lines.length) return;
  await tx.insert(municipalOrderLines).values(lines.map((line: any, index: number) => ({
    municipalOrderId,
    sourceLineId: line.id,
    name: line.name,
    description: (line.metadata as Record<string, unknown> | null)?.notes as string | undefined ?? null,
    position: line.position,
    measure: ((line.metadata as Record<string, unknown> | null)?.measure as string | null) ?? null,
    length: ((line.metadata as Record<string, unknown> | null)?.length as number | null) ?? null,
    width: ((line.metadata as Record<string, unknown> | null)?.width as number | null) ?? null,
    dimensionUnit: ((line.metadata as Record<string, unknown> | null)?.dimensionUnit as string | null) ?? null,
    quantity: line.quantity,
    unit: line.unit,
    unitPriceCents: Number(line.quantity) > 0 ? Math.round(line.amountCents / Number(line.quantity)) : line.unitPriceCents,
    amountCents: line.amountCents,
    sortOrder: index,
    productStyleText: line.productStyleText,
  })));
}

async function fillMunicipalHeader(tx: Tx, invoiceId: string, municipalOrderId: string, force = false) {
  const [row] = await tx
    .select({
      salesName: invoices.salesName,
      supervisorName: invoices.supervisorName,
      team: invoices.team,
      notes: invoices.notes,
      priceAdjustmentCents: invoices.priceAdjustmentCents,
      priceAdjustmentReason: invoices.priceAdjustmentReason,
      customerName: customers.name,
      customerPhone: customers.phone,
      customerContactName: customers.contactName,
      customerContactPhone: customers.contactPhone,
      customerWhatsapp: customers.whatsapp,
      customerAddress: customers.address,
      customerDistrict: customers.district,
    })
    .from(invoices)
    .leftJoin(customers, eq(customers.id, invoices.customerId))
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!row) return;
  const [existing] = await tx
    .select({ customerName: municipalOrders.customerName, customerContactName: municipalOrders.customerContactName, customerContactPhone: municipalOrders.customerContactPhone })
    .from(municipalOrders)
    .where(eq(municipalOrders.id, municipalOrderId))
    .limit(1);
  if (!force && existing?.customerName && (existing.customerContactName || existing.customerContactPhone)) return;
  await tx.update(municipalOrders).set({
    salesName: row.salesName,
    supervisorName: row.supervisorName,
    team: row.team,
    notes: row.notes,
    discountCents: row.priceAdjustmentReason === "總價折扣" ? Math.max(0, -Number(row.priceAdjustmentCents ?? 0)) : 0,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerContactName: row.customerContactName,
    customerContactPhone: row.customerContactPhone,
    customerWhatsapp: row.customerWhatsapp,
    customerAddress: row.customerAddress,
    customerDistrict: row.customerDistrict,
  }).where(eq(municipalOrders.id, municipalOrderId));
}

/** A grant invoice gets its municipal quotation immediately, before payment/work order. */
export async function ensureMunicipalOrder(
  tx: Tx,
  invoice: { id: string; number: string; categories: string[] },
  workOrderId?: string | null,
  options?: { syncLines?: boolean },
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
    await copyInvoiceLinesToMunicipal(tx, invoice.id, existing.id, Boolean(options?.syncLines));
    await fillMunicipalHeader(tx, invoice.id, existing.id, Boolean(options?.syncLines));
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
  if (created?.id) {
    await copyInvoiceLinesToMunicipal(tx, invoice.id, created.id);
    await fillMunicipalHeader(tx, invoice.id, created.id);
  }
  return created?.id ?? null;
}

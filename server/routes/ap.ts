import { Hono } from "hono";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  apBills, auditLogs, contractors, suppliers, users,
  workOrderAssignments, workOrderExtraWorks, workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hktDate, isValidDate } from "../accounting";

export const apRoute = new Hono<AppEnv>();
const error = (code: string, message: string) => ({ error: { code, message } });
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidDate, "不是有效日期。");
const vendorTypes = ["contractor", "supplier", "commission", "other"] as const;

const createSchema = z.object({
  vendorType: z.enum(vendorTypes),
  vendorName: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(500),
  billNumber: z.string().trim().max(100).nullable().optional(),
  billDate: dateSchema,
  dueDate: dateSchema,
  amountCents: z.number().int().positive(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
const paymentSchema = z.object({
  amountCents: z.number().int().positive(),
  paidAt: dateSchema,
  paymentReference: z.string().trim().max(200).nullable().optional(),
});

function agingBucket(days: number) {
  if (days < 0) return "not_due";
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "90+";
}
function daysBetween(from: string, to: string) {
  return Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}
function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

apRoute.get("/", requireAuth, requireCapability("report.read"), async (c) => {
  const asOf = c.req.query("asOf") ?? hktDate(new Date());
  if (!isValidDate(asOf)) return c.json(error("VALIDATION_ERROR", "asOf 必須為 YYYY-MM-DD。"), 400);
  const rows = await getDb()
    .select({
      id: apBills.id,
      vendorType: apBills.vendorType,
      vendorName: apBills.vendorName,
      description: apBills.description,
      billNumber: apBills.billNumber,
      billDate: apBills.billDate,
      dueDate: apBills.dueDate,
      amountCents: apBills.amountCents,
      paidCents: apBills.paidCents,
      paidAt: apBills.paidAt,
      paymentReference: apBills.paymentReference,
      notes: apBills.notes,
      createdBy: users.name,
      createdAt: apBills.createdAt,
    })
    .from(apBills)
    .leftJoin(users, eq(users.id, apBills.createdBy))
    .where(isNull(apBills.voidedAt))
    .orderBy(desc(apBills.dueDate));
  const mapped = rows.map((row) => {
    const outstandingCents = Math.max(0, row.amountCents - row.paidCents);
    const ageDays = daysBetween(row.dueDate, asOf);
    return {
      ...row,
      outstandingCents,
      ageDays,
      bucket: agingBucket(ageDays),
      status: outstandingCents <= 0 ? "paid" : row.paidCents > 0 ? "partial" : ageDays > 0 ? "overdue" : "open",
    };
  }).filter((row) => row.outstandingCents > 0)
    .sort((a, b) => (a.bucket === "not_due" ? 1 : 0) - (b.bucket === "not_due" ? 1 : 0) || b.ageDays - a.ageDays || a.dueDate.localeCompare(b.dueDate));
  const bucketDefinitions = [
    { key: "not_due", label: "未到期" },
    { key: "0-30", label: "逾期 0–30 日" },
    { key: "31-60", label: "逾期 31–60 日" },
    { key: "61-90", label: "逾期 61–90 日" },
    { key: "90+", label: "逾期 90 日以上" },
  ];
  return c.json({
    asOf,
    timezone: "Asia/Hong_Kong",
    basedOn: "due_date",
    totalOutstandingCents: mapped.reduce((sum, row) => sum + row.outstandingCents, 0),
    buckets: bucketDefinitions.map((bucket) => {
      const bucketRows = mapped.filter((row) => row.bucket === bucket.key);
      return { ...bucket, count: bucketRows.length, outstandingCents: bucketRows.reduce((sum, row) => sum + row.outstandingCents, 0) };
    }),
    rows: mapped,
  });
});

apRoute.post("/sync-costs", requireAuth, requireCapability("expense.manage"), async (c) => {
  const db = getDb();
  const existing = await db.select({ sourceType: apBills.sourceType, sourceId: apBills.sourceId }).from(apBills);
  const occupied = new Set(existing.map((row) => `${row.sourceType}:${row.sourceId}`));
  const assignments = await db
    .select({
      id: workOrderAssignments.id,
      workOrderId: workOrderAssignments.workOrderId,
      orderNumber: workOrders.number,
      workerName: workOrderAssignments.workerName,
      contractorName: contractors.name,
      feeCents: workOrderAssignments.feeCents,
      materialDeductionAmountCents: workOrderAssignments.materialDeductionAmountCents,
      projectCommissionEnabled: workOrderAssignments.projectCommissionEnabled,
      projectCommissionCents: workOrderAssignments.projectCommissionCents,
      createdAt: workOrderAssignments.createdAt,
    })
    .from(workOrderAssignments)
    .innerJoin(workOrders, eq(workOrders.id, workOrderAssignments.workOrderId))
    .leftJoin(contractors, eq(contractors.id, workOrderAssignments.contractorId));
  const extras = await db
    .select({
      id: workOrderExtraWorks.id,
      orderNumber: workOrders.number,
      name: workOrderExtraWorks.name,
      kind: workOrderExtraWorks.kind,
      resourceId: workOrderExtraWorks.resourceId,
      resourceName: contractors.name,
      supplierName: suppliers.name,
      priceCents: workOrderExtraWorks.priceCents,
      createdAt: workOrderExtraWorks.createdAt,
    })
    .from(workOrderExtraWorks)
    .innerJoin(workOrders, eq(workOrders.id, workOrderExtraWorks.workOrderId))
    .leftJoin(contractors, eq(contractors.id, workOrderExtraWorks.resourceId))
    .leftJoin(suppliers, eq(suppliers.id, workOrderExtraWorks.supplierId));
  const items = [
    ...assignments.map((row) => ({
      sourceType: "work_order_assignment",
      sourceId: row.id,
      vendorType: "contractor" as const,
      vendorName: row.contractorName || row.workerName || "未指定師傅",
      description: `工程單 ${row.orderNumber} 師傅費`,
      billNumber: `${row.orderNumber} 師傅費`,
      billDate: hktDate(row.createdAt),
      dueDate: addDays(hktDate(row.createdAt), 30),
      amountCents: Math.max(0, row.feeCents - row.materialDeductionAmountCents + (row.projectCommissionEnabled ? row.projectCommissionCents : 0)),
      notes: `由工程單 ${row.orderNumber} 自動匯入；來源：師傅安排 ${row.id}`,
    })),
    ...extras.map((row) => ({
      sourceType: "work_order_extra_work",
      sourceId: row.id,
      vendorType: row.resourceId ? "contractor" as const : row.supplierName ? "supplier" as const : "other" as const,
      vendorName: row.resourceName || row.supplierName || "未指定收款人",
      description: `工程單 ${row.orderNumber} 額外工程：${row.name}`,
      billNumber: `${row.orderNumber} 額外工程`,
      billDate: hktDate(row.createdAt),
      dueDate: addDays(hktDate(row.createdAt), 30),
      amountCents: Math.max(0, row.priceCents),
      notes: `由工程單 ${row.orderNumber} 自動匯入；來源：額外工程 ${row.id}`,
    })),
  ].filter((row) => row.amountCents > 0 && !occupied.has(`${row.sourceType}:${row.sourceId}`));
  if (items.length > 0) {
    await db.insert(apBills).values(items.map((row) => ({ ...row, createdBy: c.get("user").id }))).onConflictDoNothing();
    await db.insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "ap_bills_synced_from_costs",
      entityType: "ap_bill",
      after: { createdCount: items.length, vendorTypes: [...new Set(items.map((row) => row.vendorType))] },
      requestId: c.get("requestId"),
    });
  }
  return c.json({ createdCount: items.length });
});

apRoute.post("/", requireAuth, requireCapability("expense.manage"), async (c) => {
  const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "應付賬單資料不完整或不正確。"), 400);
  const input = parsed.data;
  if (input.dueDate < input.billDate) return c.json(error("INVALID_DUE_DATE", "到期日不可早於賬單日期。"), 422);
  const [row] = await getDb().insert(apBills).values({
    vendorType: input.vendorType,
    vendorName: input.vendorName,
    description: input.description,
    billNumber: input.billNumber || null,
    billDate: input.billDate,
    dueDate: input.dueDate,
    amountCents: input.amountCents,
    notes: input.notes || null,
    createdBy: c.get("user").id,
  }).returning();
  await getDb().insert(auditLogs).values({
    actorId: c.get("user").id,
    action: "ap_bill_created",
    entityType: "ap_bill",
    entityId: row.id,
    after: { vendorType: row.vendorType, vendorName: row.vendorName, amountCents: row.amountCents, dueDate: row.dueDate },
    requestId: c.get("requestId"),
  });
  return c.json(row, 201);
});

const updateSchema = createSchema.partial();
apRoute.patch("/:id", requireAuth, requireCapability("expense.manage"), async (c) => {
  const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "應付賬單資料不完整或不正確。"), 400);
  const input = parsed.data;
  const db = getDb();
  const [bill] = await db.select().from(apBills).where(and(eq(apBills.id, c.req.param("id")), isNull(apBills.voidedAt))).limit(1);
  if (!bill) return c.json(error("NOT_FOUND", "找不到應付賬單。"), 404);
  const nextBillDate = input.billDate ?? bill.billDate;
  const nextDueDate = input.dueDate ?? bill.dueDate;
  const nextAmount = input.amountCents ?? bill.amountCents;
  if (nextDueDate < nextBillDate) return c.json(error("INVALID_DUE_DATE", "到期日不可早於賬單日期。"), 422);
  if (nextAmount < bill.paidCents) return c.json(error("AMOUNT_BELOW_PAID", "應付金額不可低於已付金額。"), 422);
  const [updated] = await db.update(apBills).set({
    ...(input.vendorType ? { vendorType: input.vendorType } : {}),
    ...(input.vendorName ? { vendorName: input.vendorName } : {}),
    ...(input.description ? { description: input.description } : {}),
    ...(input.billNumber !== undefined ? { billNumber: input.billNumber || null } : {}),
    ...(input.billDate ? { billDate: input.billDate } : {}),
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
    ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
    updatedAt: new Date(),
  }).where(eq(apBills.id, bill.id)).returning();
  await db.insert(auditLogs).values({ actorId: c.get("user").id, action: "ap_bill_updated", entityType: "ap_bill", entityId: bill.id,
    before: { vendorName: bill.vendorName, description: bill.description, dueDate: bill.dueDate, amountCents: bill.amountCents },
    after: { vendorName: updated.vendorName, description: updated.description, dueDate: updated.dueDate, amountCents: updated.amountCents }, requestId: c.get("requestId") });
  return c.json(updated);
});

apRoute.post("/:id/payments", requireAuth, requireCapability("expense.manage"), async (c) => {
  const parsed = paymentSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "付款資料不完整或不正確。"), 400);
  const db = getDb();
  const [bill] = await db.select().from(apBills).where(and(eq(apBills.id, c.req.param("id")), isNull(apBills.voidedAt))).limit(1);
  if (!bill) return c.json(error("NOT_FOUND", "找不到應付賬單。"), 404);
  const remaining = bill.amountCents - bill.paidCents;
  if (parsed.data.amountCents > remaining) return c.json(error("PAYMENT_EXCEEDS_DUE", "付款金額不可超過未付金額。"), 422);
  const nextPaid = bill.paidCents + parsed.data.amountCents;
  const [updated] = await db.update(apBills).set({
    paidCents: nextPaid,
    paidAt: parsed.data.paidAt,
    paymentReference: parsed.data.paymentReference || bill.paymentReference,
    updatedAt: new Date(),
  }).where(eq(apBills.id, bill.id)).returning();
  await db.insert(auditLogs).values({
    actorId: c.get("user").id,
    action: "ap_bill_payment_recorded",
    entityType: "ap_bill",
    entityId: bill.id,
    after: { amountCents: parsed.data.amountCents, paidCents: nextPaid, paidAt: parsed.data.paidAt },
    requestId: c.get("requestId"),
  });
  return c.json(updated);
});

apRoute.delete("/:id", requireAuth, requireCapability("expense.manage"), async (c) => {
  const [bill] = await getDb().update(apBills).set({ voidedAt: new Date(), updatedAt: new Date() }).where(and(eq(apBills.id, c.req.param("id")), isNull(apBills.voidedAt))).returning();
  if (!bill) return c.json(error("NOT_FOUND", "找不到應付賬單。"), 404);
  await getDb().insert(auditLogs).values({ actorId: c.get("user").id, action: "ap_bill_voided", entityType: "ap_bill", entityId: bill.id, after: { vendorName: bill.vendorName, amountCents: bill.amountCents }, requestId: c.get("requestId") });
  return c.json({ ok: true });
});

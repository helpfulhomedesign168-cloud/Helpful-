import { Hono } from "hono";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { apBills, auditLogs, users } from "../db/schema";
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

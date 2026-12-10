import { createHash } from "node:crypto";
import { Hono } from "hono";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  contractors,
  customers,
  expenses,
  invoices,
  suppliers,
  users,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hktDate, isValidDate } from "../accounting";

const manualCategorySchema = z.enum(["contractor_fee", "materials", "other"]);
const createSchema = z.object({
  category: manualCategorySchema,
  amountCents: z.number().int().positive(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isValidDate, "付款日期不是有效日期。"),
  method: z.enum(["cash", "fps", "transfer", "cheque"]),
  reference: z.string().trim().max(200).nullable().optional(),
  workOrderId: z.string().uuid().nullable().optional(),
  contractorId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
const categoryNames = { contractor_fee: "師傅工錢", commission: "佣金", materials: "材料", other: "其他" } as const;

const error = (code: string, message: string) => ({ error: { code, message } });
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  }
  return value;
};

async function listPayload(c: any) {
  const today = hktDate(new Date());
  const from = c.req.query("from") ?? `${today.slice(0, 7)}-01`;
  const to = c.req.query("to") ?? today;
  if (!isValidDate(from) || !isValidDate(to) || from > to) throw new Error("INVALID_RANGE");
  const category = c.req.query("category");
  if (category && !Object.keys(categoryNames).includes(category)) throw new Error("INVALID_CATEGORY");
  const page = Number(c.req.query("page") ?? 1);
  const pageSize = Number(c.req.query("pageSize") ?? 50);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error("INVALID_PAGE");
  const includeLegacyCommission = c.req.query("includeLegacyCommission") === "true";
  const legacyManualCommissionCondition = sql`${expenses.category} = 'commission' and ${expenses.commissionPayoutId} is null`;
  const conditions = [gte(expenses.paidAt, from), lte(expenses.paidAt, to), isNull(expenses.voidedAt)];
  if (!includeLegacyCommission) conditions.push(sql`not (${expenses.category} = 'commission' and ${expenses.commissionPayoutId} is null)`);
  if (category) conditions.push(eq(expenses.category, category as keyof typeof categoryNames));
  const where = and(...conditions);
  const db = getDb();
  const rows = await db
    .select({
      id: expenses.id,
      category: expenses.category,
      amountCents: expenses.amountCents,
      paidAt: expenses.paidAt,
      method: expenses.method,
      reference: expenses.reference,
      notes: expenses.notes,
      workOrderId: expenses.workOrderId,
      workOrderNumber: workOrders.number,
      invoiceNumber: invoices.number,
      customerName: customers.name,
      contractorName: contractors.name,
      supplierName: suppliers.name,
      commissionPayoutId: expenses.commissionPayoutId,
      createdByName: users.name,
      createdAt: expenses.createdAt,
    })
    .from(expenses)
    .leftJoin(workOrders, eq(expenses.workOrderId, workOrders.id))
    .leftJoin(invoices, eq(workOrders.invoiceId, invoices.id))
    .leftJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(contractors, eq(expenses.contractorId, contractors.id))
    .leftJoin(suppliers, eq(expenses.supplierId, suppliers.id))
    .innerJoin(users, eq(expenses.createdBy, users.id))
    .where(where)
    .orderBy(desc(expenses.paidAt), desc(expenses.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [totals] = await db.select({
    total: sql<number>`count(*)::int`,
    totalCents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::bigint`,
  }).from(expenses).where(where);
  const categoryRows = await db.select({
    category: expenses.category,
    count: sql<number>`count(*)::int`,
    amountCents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::bigint`,
  }).from(expenses).where(where).groupBy(expenses.category);
  const [legacyManualCommission] = await db.select({
    count: sql<number>`count(*)::int`,
    amountCents: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::bigint`,
  }).from(expenses).where(and(
    legacyManualCommissionCondition,
    gte(expenses.paidAt, from),
    lte(expenses.paidAt, to),
    isNull(expenses.voidedAt),
  ));
  const byCategory = Object.keys(categoryNames).map((key) => {
    const row = categoryRows.find((item) => item.category === key);
    return { category: key, label: categoryNames[key as keyof typeof categoryNames], count: Number(row?.count ?? 0), amountCents: Number(row?.amountCents ?? 0) };
  });
  return {
    from,
    to,
    page,
    pageSize,
    total: Number(totals?.total ?? 0),
    totalCents: Number(totals?.totalCents ?? 0),
    legacyManualCommissionCount: Number(legacyManualCommission?.count ?? 0),
    excludedLegacyCommissionCents: includeLegacyCommission ? 0 : Number(legacyManualCommission?.amountCents ?? 0),
    legacyCommissionIncluded: includeLegacyCommission,
    includeLegacyCommission,
    byCategory,
    rows,
  };
}

export const expensesRoute = new Hono<AppEnv>();

expensesRoute.get("/", requireAuth, requireCapability("report.read"), async (c) => {
  try {
    return c.json(await listPayload(c));
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (code === "INVALID_PAGE") return c.json(error("VALIDATION_ERROR", "page/pageSize 不正確。"), 400);
    if (code === "INVALID_RANGE" || code === "INVALID_CATEGORY") {
      return c.json(error("VALIDATION_ERROR", "日期或類別不正確。"), 400);
    }
    throw e;
  }
});

expensesRoute.post("/", requireAuth, requireCapability("expense.manage"), async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) return c.json(error("VALIDATION_ERROR", "支出資料不正確。"), 400);
  const input = parsed.data;
  const db = getDb();
  const actorId = c.get("user").id;
  const idempotencyKey = c.req.header("Idempotency-Key")?.trim() || null;
  const idempotencyHash = idempotencyKey ? createHash("sha256").update(JSON.stringify(canonical({ actorId, input }))).digest("hex") : null;
  if (idempotencyKey) {
    const [existing] = await db.select().from(expenses).where(eq(expenses.idempotencyKey, idempotencyKey)).limit(1);
    if (existing) {
      if (existing.idempotencyHash !== idempotencyHash) return c.json(error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他支出。"), 409);
      return c.json(existing, 200);
    }
  }
  if (input.workOrderId) {
    const [order] = await db.select({ id: workOrders.id }).from(workOrders).where(eq(workOrders.id, input.workOrderId)).limit(1);
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
  }
  if (input.contractorId) {
    const [contractor] = await db.select({ id: contractors.id }).from(contractors).where(eq(contractors.id, input.contractorId)).limit(1);
    if (!contractor) return c.json(error("NOT_FOUND", "找不到師傅。"), 404);
  }
  if (input.supplierId) {
    const [supplier] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, input.supplierId)).limit(1);
    if (!supplier) return c.json(error("NOT_FOUND", "找不到供應商。"), 404);
  }
  try {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx.insert(expenses).values({
        ...input,
        reference: input.reference || null,
        notes: input.notes || null,
        idempotencyKey,
        idempotencyHash,
        createdBy: actorId,
      }).returning();
      await tx.insert(auditLogs).values({
        actorId,
        action: "expense_created",
        entityType: "expense",
        entityId: row.id,
        after: {
          category: row.category,
          amountCents: row.amountCents,
          paidAt: row.paidAt,
          method: row.method,
          workOrderId: row.workOrderId,
          contractorId: row.contractorId,
          supplierId: row.supplierId,
          reference: row.reference,
          notes: row.notes,
          commissionPayoutId: row.commissionPayoutId,
        },
        requestId: c.get("requestId"),
      });
      return row;
    });
    return c.json(created, 201);
  } catch (e) {
    if ((e as { code?: string }).code === "23505" && idempotencyKey) {
      const [existing] = await db.select().from(expenses).where(eq(expenses.idempotencyKey, idempotencyKey)).limit(1);
      if (existing?.idempotencyHash === idempotencyHash) return c.json(existing, 200);
      return c.json(error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他支出。"), 409);
    }
    throw e;
  }
});

expensesRoute.delete("/:id", requireAuth, requireCapability("expense.manage"), async (c) => {
  const [existing] = await getDb().select().from(expenses).where(eq(expenses.id, c.req.param("id"))).limit(1);
  if (!existing) return c.json(error("NOT_FOUND", "找不到支出紀錄。"), 404);
  if (existing.commissionPayoutId) return c.json(error("EXPENSE_FROM_PAYOUT", "由佣金批次自動產生的支出不可刪除。"), 409);
  if (existing.voidedAt) return c.json(error("ALREADY_VOIDED", "此支出已作廢。"), 409);
  const result = await getDb().transaction(async (tx) => {
    const [voided] = await tx.update(expenses).set({
      voidedAt: new Date(),
      voidedBy: c.get("user").id,
      voidReason: "manual void",
      updatedAt: new Date(),
    }).where(and(eq(expenses.id, existing.id), isNull(expenses.voidedAt))).returning();
    if (!voided) return null;
    await tx.insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "expense_voided",
      entityType: "expense",
      entityId: existing.id,
      before: {
        category: existing.category,
        amountCents: existing.amountCents,
        paidAt: existing.paidAt,
        method: existing.method,
        reference: existing.reference,
        contractorId: existing.contractorId,
        supplierId: existing.supplierId,
        notes: existing.notes,
        commissionPayoutId: existing.commissionPayoutId,
      },
      requestId: c.get("requestId"),
    });
    return voided;
  });
  if (!result) return c.json(error("ALREADY_VOIDED", "此支出已作廢。"), 409);
  return c.json({ ok: true });
});

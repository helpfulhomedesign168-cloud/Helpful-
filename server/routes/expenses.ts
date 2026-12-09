import { Hono } from "hono";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  contractors,
  customers,
  expenses,
  invoices,
  users,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hktDate, isValidDate } from "../accounting";

const createSchema = z.object({
  category: z.enum(["contractor_fee", "commission", "materials", "other"]),
  amountCents: z.number().int().positive(),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  method: z.enum(["cash", "fps", "transfer", "cheque"]),
  reference: z.string().trim().max(200).nullable().optional(),
  workOrderId: z.string().uuid().nullable().optional(),
  contractorId: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const categoryNames = { contractor_fee: "師傅工錢", commission: "佣金", materials: "材料", other: "其他" } as const;

export const expensesRoute = new Hono<AppEnv>();

expensesRoute.get(
  "/",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const today = hktDate(new Date());
    const from = c.req.query("from") ?? `${today.slice(0, 7)}-01`;
    const to = c.req.query("to") ?? today;
    if (!isValidDate(from) || !isValidDate(to) || from > to) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "日期範圍不正確。" } }, 400);
    }
    const category = c.req.query("category");
    if (category && !Object.keys(categoryNames).includes(category)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "支出類別不正確。" } }, 400);
    }
    const conditions = [gte(expenses.paidAt, from), lte(expenses.paidAt, to)];
    if (category) conditions.push(eq(expenses.category, category as keyof typeof categoryNames));
    const rows = await getDb()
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
        commissionPayoutId: expenses.commissionPayoutId,
        createdByName: users.name,
        createdAt: expenses.createdAt,
      })
      .from(expenses)
      .leftJoin(workOrders, eq(expenses.workOrderId, workOrders.id))
      .leftJoin(invoices, eq(workOrders.invoiceId, invoices.id))
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(contractors, eq(expenses.contractorId, contractors.id))
      .innerJoin(users, eq(expenses.createdBy, users.id))
      .where(and(...conditions))
      .orderBy(desc(expenses.paidAt), desc(expenses.createdAt));
    const byCategory = Object.keys(categoryNames).map((key) => ({
      category: key,
      label: categoryNames[key as keyof typeof categoryNames],
      count: rows.filter((row) => row.category === key).length,
      amountCents: rows.filter((row) => row.category === key).reduce((sum, row) => sum + row.amountCents, 0),
    }));
    return c.json({
      from,
      to,
      rows,
      totalCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
      byCategory,
    });
  },
);

expensesRoute.post(
  "/",
  requireAuth,
  requireCapability("expense.manage"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: { code: "VALIDATION_ERROR", message: "支出資料不正確。" } }, 400);
    const db = getDb();
    if (parsed.data.workOrderId) {
      const [order] = await db.select({ id: workOrders.id }).from(workOrders).where(eq(workOrders.id, parsed.data.workOrderId)).limit(1);
      if (!order) return c.json({ error: { code: "NOT_FOUND", message: "找不到工程單。" } }, 404);
    }
    if (parsed.data.contractorId) {
      const [contractor] = await db.select({ id: contractors.id }).from(contractors).where(eq(contractors.id, parsed.data.contractorId)).limit(1);
      if (!contractor) return c.json({ error: { code: "NOT_FOUND", message: "找不到師傅。" } }, 404);
    }
    const [created] = await db.insert(expenses).values({
      ...parsed.data,
      reference: parsed.data.reference || null,
      notes: parsed.data.notes || null,
      createdBy: c.get("user").id,
    }).returning();
    await db.insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "expense_created",
      entityType: "expense",
      entityId: created.id,
      after: {
        category: created.category,
        amountCents: created.amountCents,
        paidAt: created.paidAt,
        method: created.method,
        workOrderId: created.workOrderId,
      },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

expensesRoute.delete(
  "/:id",
  requireAuth,
  requireCapability("expense.manage"),
  async (c) => {
    const [deleted] = await getDb().delete(expenses).where(eq(expenses.id, c.req.param("id"))).returning();
    if (!deleted) return c.json({ error: { code: "NOT_FOUND", message: "找不到支出紀錄。" } }, 404);
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "expense_deleted",
      entityType: "expense",
      entityId: deleted.id,
      before: {
        category: deleted.category,
        amountCents: deleted.amountCents,
        paidAt: deleted.paidAt,
        method: deleted.method,
        reference: deleted.reference,
      },
      requestId: c.get("requestId"),
    });
    return c.json({ ok: true });
  },
);

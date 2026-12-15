import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { customers, invoices, payments, receipts, users } from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hktDate, isValidDate } from "../accounting";
import { auditLogs } from "../db/schema";

export const receiptsRoute = new Hono<AppEnv>();

receiptsRoute.get(
  "/",
  requireAuth,
  requireCapability("payment.read"),
  async (c) => {
    const page = Number(c.req.query("page") ?? 1);
    const pageSize = Number(c.req.query("pageSize") ?? 20);
    if (!Number.isInteger(page) || page < 1) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "page 必須為正整數。" } }, 400);
    }
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "pageSize 必須為 1–100。" } }, 400);
    }
    const from = c.req.query("from");
    const to = c.req.query("to");
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "日期格式必須為 YYYY-MM-DD。" } }, 400);
    }
    const effectiveFrom = from ?? undefined;
    const effectiveTo = to ?? (from ? hktDate(new Date()) : undefined);
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "開始日期不可晚於結束日期。" } }, 400);
    }
    const invoiceId = c.req.query("invoiceId");
    const customerId = c.req.query("customerId");
    const q = c.req.query("q")?.trim();
    const conditions: ReturnType<typeof and>[] = [];
    if (effectiveFrom) conditions.push(sql`(${receipts.issuedAt} AT TIME ZONE 'Asia/Hong_Kong')::date >= ${effectiveFrom}::date`);
    if (effectiveTo) conditions.push(sql`(${receipts.issuedAt} AT TIME ZONE 'Asia/Hong_Kong')::date <= ${effectiveTo}::date`);
    if (invoiceId) conditions.push(eq(invoices.id, invoiceId));
    if (customerId) conditions.push(eq(customers.id, customerId));
    if (q) {
      conditions.push(sql`(strpos(lower(${receipts.number}), lower(${q})) > 0 OR strpos(lower(${invoices.number}), lower(${q})) > 0 OR strpos(lower(${customers.name}), lower(${q})) > 0)`);
    }
    const db = getDb();
    const base = db
      .select({
        id: receipts.id,
        number: receipts.number,
        issuedAt: receipts.issuedAt,
        amountCents: receipts.amountCents,
        paymentId: payments.id,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        customerName: customers.name,
        issuedByName: users.name,
        method: payments.method,
        paymentAccount: payments.paymentAccount,
        paidAt: payments.paidAt,
      })
      .from(receipts)
      .innerJoin(payments, eq(receipts.paymentId, payments.id))
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .innerJoin(users, eq(receipts.issuedBy, users.id));
    const where = conditions.length ? and(...conditions) : undefined;
    const items = await base
      .where(where)
      .orderBy(desc(receipts.issuedAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [totalRow] = await db
      .select({
        total: sql<number>`count(*)::int`,
        totalAmountCents: sql<number>`coalesce(sum(${receipts.amountCents}), 0)::bigint`,
      })
      .from(receipts)
      .innerJoin(payments, eq(receipts.paymentId, payments.id))
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(where);
    return c.json({
      items,
      page,
      pageSize,
      total: Number(totalRow?.total ?? 0),
      totalAmountCents: Number(totalRow?.totalAmountCents ?? 0),
    });
  },
);

receiptsRoute.get(
  "/:id",
  requireAuth,
  requireCapability("payment.read"),
  async (c) => {
    const rows = await getDb()
      .select({
        id: receipts.id,
        number: receipts.number,
        amountCents: receipts.amountCents,
        issuedAt: receipts.issuedAt,
        paymentId: payments.id,
        installment: payments.installment,
        paidAt: payments.paidAt,
        method: payments.method,
        paymentAccount: payments.paymentAccount,
        reference: payments.reference,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        customer: {
          name: customers.name,
          phone: customers.phone,
          contactName: customers.contactName,
          contactPhone: customers.contactPhone,
          address: customers.address,
          district: customers.district,
        },
        issuedBy: users.name,
      })
      .from(receipts)
      .innerJoin(payments, eq(receipts.paymentId, payments.id))
      .innerJoin(invoices, eq(payments.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .innerJoin(users, eq(receipts.issuedBy, users.id))
      .where(eq(receipts.id, c.req.param("id")))
      .limit(1);
    if (!rows[0]) {
      return c.json({ error: { code: "NOT_FOUND", message: "找不到收據。" } }, 404);
    }
    return c.json(rows[0]);
  },
);

const receiptDateSchema = z.object({
  issuedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

receiptsRoute.patch(
  "/:id",
  requireAuth,
  requireCapability("receipt.issue"),
  async (c) => {
    const parsed = receiptDateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "收據日期不正確。" } }, 400);
    }
    const [existing] = await getDb()
      .select()
      .from(receipts)
      .where(eq(receipts.id, c.req.param("id")))
      .limit(1);
    if (!existing) return c.json({ error: { code: "NOT_FOUND", message: "找不到收據。" } }, 404);
    const issuedAt = new Date(`${parsed.data.issuedAt}T12:00:00+08:00`);
    const [updated] = await getDb()
      .update(receipts)
      .set({ issuedAt })
      .where(eq(receipts.id, existing.id))
      .returning();
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "receipt_date_updated",
      entityType: "receipt",
      entityId: existing.id,
      before: { issuedAt: existing.issuedAt },
      after: { issuedAt },
      requestId: c.get("requestId"),
    });
    return c.json(updated);
  },
);

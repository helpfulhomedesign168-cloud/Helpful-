import { Hono } from "hono";
import { and, desc, eq, ilike, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  customers,
  files,
  invoiceLines,
  invoicePaymentPlan,
  invoiceVersions,
  invoices,
  notifications,
  payments,
  users,
  workOrderAssignments,
  workOrderDeductions,
  workOrderExtraWorks,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hasCapability } from "../permissions";

const updateSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  status: z.enum(["in_progress"]).optional(),
  dateReason: z.string().trim().max(500).optional(),
});

const assignSchema = z.object({
  csOwnerId: z.string().uuid(),
});

const finalPaymentSchema = z.object({
  amountCents: z.number().int().positive(),
  method: z.enum(["cash", "fps", "transfer", "cheque", "na"]),
  paymentAccount: z.string().trim().max(120).optional(),
  custody: z.enum(["company", "sales"]).default("company"),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
  proofFileId: z.string().uuid().optional(),
  collectionSource: z.enum(["customer", "contractor", "other"]).default("customer"),
});

const extraWorkSchema = z.object({
  kind: z.enum(["measure", "delivery", "transport", "fabrication"]),
  name: z.string().trim().min(1).max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(1000).optional(),
  priceCents: z.number().int().nonnegative().default(0),
  resourceId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  category: z.string().trim().max(80).optional(),
});

const deductionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  amountCents: z.number().int().nonnegative().default(0),
  notes: z.string().trim().max(1000).optional(),
});

const assignmentSchema = z.object({
  contractorId: z.string().uuid().optional(),
  workerName: z.string().trim().min(1).max(120),
  trade: z.string().trim().max(80).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  feeCents: z.number().int().nonnegative().default(0),
  feeMode: z.enum(["project60", "daily", "fixed", "custom"]).optional().default("custom"),
  projectCommissionEnabled: z.boolean().optional().default(false),
  projectCommissionCents: z.number().int().nonnegative().optional().default(0),
  notes: z.string().trim().max(1000).optional(),
  lineIds: z.array(z.string().uuid()).max(300).optional(),
  time: z.string().trim().max(40).optional(),
  materialDeductionItem: z.string().trim().max(200).optional(),
  materialDeductionAmountCents: z.number().int().nonnegative().optional(),
});

const error = (code: string, message: string) => ({
  error: { code, message },
});

function isAdmin(role: string) {
  return role === "admin" || role === "admin_staff";
}

function canSeeOrder(
  user: { id: string; role: string },
  order: { csOwnerId: string | null },
) {
  if (isAdmin(user.role) || user.role === "cs_supervisor") return true;
  if (user.role === "finance" || user.role === "finance_supervisor") return true;
  if (user.role === "invoice_clerk") return true;
  if (user.role === "cs" || user.role === "group_buy_cs") return order.csOwnerId === user.id;
  return false;
}

async function orderDetail(id: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: workOrders.id,
      number: workOrders.number,
      status: workOrders.status,
      csOwnerId: workOrders.csOwnerId,
      csOwnerName: users.name,
      startDate: workOrders.startDate,
      endDate: workOrders.endDate,
      notes: workOrders.notes,
      groupId: workOrders.groupId,
      dateChanges: workOrders.dateChanges,
      releasedAt: workOrders.releasedAt,
      completedAt: workOrders.completedAt,
      closedAt: workOrders.closedAt,
      closedBy: workOrders.closedBy,
      invoice: {
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        categories: invoices.categories,
        grantApplicationNumber: invoices.grantApplicationNumber,
        grantApprovedAmountCents: invoices.grantApprovedAmountCents,
        currentVersion: invoices.currentVersion,
      },
      customer: {
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        whatsapp: customers.whatsapp,
        address: customers.address,
        district: customers.district,
      },
    })
    .from(workOrders)
    .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(users, eq(workOrders.csOwnerId, users.id))
    .where(eq(workOrders.id, id))
    .limit(1);
  if (!rows[0]) return null;
  const order = rows[0];
  const [pendingFinal] = await db
    .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint` })
    .from(payments)
    .where(and(
      eq(payments.invoiceId, order.invoice.id),
      eq(payments.status, "pending"),
      eq(payments.isFinal, true),
    ));
  const version = await db
    .select()
    .from(invoiceVersions)
    .where(
      and(
        eq(invoiceVersions.invoiceId, order.invoice.id),
        eq(invoiceVersions.versionNo, order.invoice.currentVersion),
      ),
    )
    .limit(1);
  const lines = version[0]
    ? await db
        .select()
        .from(invoiceLines)
        .where(eq(invoiceLines.versionId, version[0].id))
        .orderBy(invoiceLines.sortOrder, invoiceLines.id)
    : [];
  return {
    ...order,
    pendingFinalCents: Number(pendingFinal?.total ?? 0),
    lines: lines.map((line) => ({
      id: line.id,
      name: line.name,
      position: line.position,
      quantity: line.quantity,
      unit: line.unit,
      unitPriceCents: line.unitPriceCents,
      amountCents: line.amountCents,
      variationKind: ((line.metadata as Record<string, unknown> | null)?.variationKind as string | null) ?? null,
      commissionExcludedForSales: Boolean((line.metadata as Record<string, unknown> | null)?.commissionExcludedForSales),
    })),
  };
}

export const workOrdersRoute = new Hono<AppEnv>();

workOrdersRoute.get(
  "/",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const user = c.get("user");
    const status = c.req.query("status");
    const q = c.req.query("q")?.trim();
    const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 100);
    const conditions = [];
    if (status) conditions.push(eq(workOrders.status, status as never));
    if (user.role === "cs" || user.role === "group_buy_cs") {
      conditions.push(eq(workOrders.csOwnerId, user.id));
    }
    if (q) {
      conditions.push(
        or(
          ilike(workOrders.number, `%${q}%`),
          ilike(invoices.number, `%${q}%`),
          ilike(customers.name, `%${q}%`),
          ilike(customers.phone, `%${q}%`),
        ),
      );
    }
    const rows = await getDb()
      .select({
        id: workOrders.id,
        number: workOrders.number,
        status: workOrders.status,
        csOwnerId: workOrders.csOwnerId,
        csOwnerName: users.name,
        startDate: workOrders.startDate,
        endDate: workOrders.endDate,
        releasedAt: workOrders.releasedAt,
        completedAt: workOrders.completedAt,
        closedAt: workOrders.closedAt,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        salesName: invoices.salesName,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        categories: invoices.categories,
        customerName: customers.name,
        phone: customers.phone,
        district: customers.district,
        address: customers.address,
      })
      .from(workOrders)
      .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(users, eq(workOrders.csOwnerId, users.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(workOrders.releasedAt))
      .limit(limit);
    const withPercent = rows.map((row) => ({
      ...row,
      paidPercent: row.totalCents > 0 ? Math.round((row.validPaidCents / row.totalCents) * 100) : 0,
    }));
    if (!hasCapability(user.role, "payment.read") && !hasCapability(user.role, "payment.progress.read")) {
      return c.json(withPercent.map((row) => ({ ...row, validPaidCents: 0 })));
    }
    return c.json(withPercent);
  },
);

workOrdersRoute.get(
  "/summary",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const user = c.get("user");
    const month = c.req.query("month")?.trim();
    const category = c.req.query("category")?.trim();
    const salesName = c.req.query("salesName")?.trim();
    const cs = c.req.query("cs")?.trim();
    const q = c.req.query("q")?.trim();
    const conditions = [];
    if (user.role === "cs" || user.role === "group_buy_cs") {
      conditions.push(eq(workOrders.csOwnerId, user.id));
    }
    if (month) conditions.push(sql`to_char(${workOrders.releasedAt}, 'YYYY-MM') = ${month}`);
    if (category) conditions.push(sql`${invoices.categories} @> ${JSON.stringify([category])}::jsonb`);
    if (salesName) conditions.push(eq(invoices.salesName, salesName));
    if (cs === "unassigned") conditions.push(isNull(workOrders.csOwnerId));
    else if (cs) conditions.push(eq(users.name, cs));
    if (q) {
      conditions.push(or(
        ilike(workOrders.number, `%${q}%`),
        ilike(invoices.number, `%${q}%`),
        ilike(customers.name, `%${q}%`),
        ilike(customers.phone, `%${q}%`),
      ));
    }
    const grouped = await getDb()
      .select({
        role: users.role,
        cents: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::bigint`,
        count: sql<number>`count(*)::int`,
      })
      .from(workOrders)
      .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(users, eq(workOrders.csOwnerId, users.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .groupBy(users.role);
    let totalCents = 0;
    let count = 0;
    let engineeringCents = 0;
    let engineeringCount = 0;
    let groupBuyCents = 0;
    let groupBuyCount = 0;
    for (const row of grouped) {
      const cents = Number(row.cents ?? 0);
      const rowCount = Number(row.count ?? 0);
      totalCents += cents;
      count += rowCount;
      if (row.role === "group_buy_cs") {
        groupBuyCents += cents;
        groupBuyCount += rowCount;
      } else {
        engineeringCents += cents;
        engineeringCount += rowCount;
      }
    }
    return c.json({ totalCents, count, engineeringCents, engineeringCount, groupBuyCents, groupBuyCount });
  },
);

workOrdersRoute.get(
  "/closing-summary",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const user = c.get("user");
    const month = c.req.query("month")?.trim() || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
    const cs = c.req.query("cs")?.trim();
    const scope = [];
    if (user.role === "cs" || user.role === "group_buy_cs") scope.push(eq(workOrders.csOwnerId, user.id));
    if (cs === "unassigned") scope.push(isNull(workOrders.csOwnerId));
    else if (cs) scope.push(eq(users.name, cs));
    const [collected] = await getDb()
      .select({
        cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint`,
        count: sql<number>`count(*)::int`,
      })
      .from(payments)
      .innerJoin(workOrders, eq(workOrders.invoiceId, payments.invoiceId))
      .leftJoin(users, eq(users.id, workOrders.csOwnerId))
      .where(and(
        ...scope,
        eq(payments.isFinal, true),
        eq(payments.status, "valid"),
        sql`to_char(${payments.paidAt}, 'YYYY-MM') = ${month}`,
      ));
    const [pending] = await getDb()
      .select({
        cents: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint`,
        count: sql<number>`count(*)::int`,
      })
      .from(payments)
      .innerJoin(workOrders, eq(workOrders.invoiceId, payments.invoiceId))
      .leftJoin(users, eq(users.id, workOrders.csOwnerId))
      .where(and(...scope, eq(payments.isFinal, true), eq(payments.status, "pending")));
    const [closed] = await getDb()
      .select({ count: sql<number>`count(*)::int` })
      .from(workOrders)
      .leftJoin(users, eq(users.id, workOrders.csOwnerId))
      .where(and(
        ...scope,
        isNotNull(workOrders.closedAt),
        sql`to_char(${workOrders.closedAt}, 'YYYY-MM') = ${month}`,
      ));
    const [outstanding] = await getDb()
      .select({
        cents: sql<number>`coalesce(sum(greatest(0, ${invoices.totalCents} - ${invoices.validPaidCents})), 0)::bigint`,
        count: sql<number>`count(*)::int`,
      })
      .from(workOrders)
      .innerJoin(invoices, eq(workOrders.invoiceId, invoices.id))
      .leftJoin(users, eq(users.id, workOrders.csOwnerId))
      .where(and(
        ...scope,
        eq(workOrders.status, "completed"),
        isNull(workOrders.closedAt),
        sql`${invoices.validPaidCents} < ${invoices.totalCents}`,
      ));
    return c.json({
      month,
      collectedCents: Number(collected?.cents ?? 0),
      collectedCount: Number(collected?.count ?? 0),
      closedCount: Number(closed?.count ?? 0),
      pendingFinalCents: Number(pending?.cents ?? 0),
      pendingFinalCount: Number(pending?.count ?? 0),
      outstandingCents: Number(outstanding?.cents ?? 0),
      outstandingCount: Number(outstanding?.count ?? 0),
    });
  },
);

workOrdersRoute.post(
  "/:id/final-payment",
  requireAuth,
  requireCapability("workorder.collect_final"),
  async (c) => {
    const parsed = finalPaymentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(error("VALIDATION_ERROR", "尾數收款資料不正確。"), 400);
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) return c.json(error("FORBIDDEN", "你沒有此工程單的權限。"), 403);
    if (order.status !== "completed") return c.json(error("WORK_ORDER_NOT_COMPLETED", "請先完成工程，才可登記尾數收款。"), 409);
    if (order.closedAt) return c.json(error("WORK_ORDER_CLOSED", "此工程單已 closing。"), 409);
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, order.invoice.id)).for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉。") };
      const [occupied] = await tx
        .select({ total: sql<number>`coalesce(sum(case when ${payments.status} in ('valid','pending') then ${payments.amountCents} else 0 end), 0)::bigint` })
        .from(payments)
        .where(eq(payments.invoiceId, invoice.id));
      const available = Math.max(0, invoice.totalCents - Number(occupied?.total ?? 0));
      if (available <= 0) return { status: 409, body: error("PAYMENT_ALREADY_COVERED", "此發票已收足或已有待核對收款。") };
      if (parsed.data.amountCents > available) return { status: 422, body: error("PAYMENT_EXCEEDS_OUTSTANDING", "收款金額不可超過尚欠尾數。") };
      if (parsed.data.proofFileId) {
        const [proof] = await tx.select({ id: files.id }).from(files).where(and(eq(files.id, parsed.data.proofFileId), eq(files.ownerType, "invoice"), eq(files.ownerId, invoice.id))).limit(1);
        if (!proof) return { status: 422, body: error("INVALID_PROOF", "付款證明不屬於此發票。") };
      }
      const [version] = await tx.select({ id: invoiceVersions.id }).from(invoiceVersions).where(and(eq(invoiceVersions.invoiceId, invoice.id), eq(invoiceVersions.versionNo, invoice.currentVersion))).limit(1);
      if (!version) return { status: 409, body: error("INVOICE_VERSION_NOT_FOUND", "找不到發票版本。") };
      const [lastPlan] = await tx.select({ installment: invoicePaymentPlan.installment }).from(invoicePaymentPlan).where(eq(invoicePaymentPlan.invoiceId, invoice.id)).orderBy(desc(invoicePaymentPlan.installment)).limit(1);
      const [created] = await tx.insert(payments).values({
        invoiceId: invoice.id,
        versionId: version.id,
        installment: lastPlan?.installment ?? 1,
        amountCents: parsed.data.amountCents,
        method: parsed.data.method,
        paymentAccount: parsed.data.paymentAccount,
        custody: parsed.data.custody,
        cleared: false,
        status: "pending",
        paidAt: parsed.data.paidAt,
        reference: parsed.data.reference,
        notes: parsed.data.notes,
        proofFileId: parsed.data.proofFileId,
        createdBy: c.get("user").id,
        isFinal: true,
        collectionSource: parsed.data.collectionSource,
      }).returning();
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "final_payment_registered",
        entityType: "work_order",
        entityId: order.id,
        after: { paymentId: created.id, amountCents: parsed.data.amountCents, collectionSource: parsed.data.collectionSource },
        requestId: c.get("requestId"),
      });
      const financeRecipients = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(or(eq(users.role, "finance"), eq(users.role, "finance_supervisor")), eq(users.active, true)));
      if (financeRecipients.length) {
        await tx.insert(notifications).values(financeRecipients.map((recipient: { id: string }) => ({
          userId: recipient.id,
          title: "尾數收款待核對",
          body: `工程單 ${order.number} 已登記尾數 HK$${(parsed.data.amountCents / 100).toFixed(2)}，請核對收款及銀行交易。`,
          entityType: "invoice",
          entityId: order.invoice.id,
        })));
      }
      return { status: 201, body: created };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

workOrdersRoute.get(
  "/:id",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const user = c.get("user");
    const detail = await orderDetail(c.req.param("id"));
    if (!detail) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(user, detail)) {
      return c.json(error("FORBIDDEN", "你沒有查看此工程的權限。"), 403);
    }
    if (!hasCapability(user.role, "payment.read") && !hasCapability(user.role, "payment.progress.read")) {
      return c.json({
        ...detail,
        invoice: {
          ...detail.invoice,
          validPaidCents: 0,
          grantApprovedAmountCents: null,
        },
      });
    }
    if (!hasCapability(user.role, "payment.read")) {
      return c.json({
        ...detail,
        invoice: { ...detail.invoice, grantApprovedAmountCents: null },
      });
    }
    return c.json(detail);
  },
);

workOrdersRoute.post(
  "/:id/assign",
  requireAuth,
  requireCapability("workorder.assign"),
  async (c) => {
    const parsed = assignSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "請選擇有效的 CS 同事。",
          },
        },
        400,
      );
    }
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可重新分配。"), 409);
    }
    const [owner] = await getDb()
      .select({ id: users.id, name: users.name, role: users.role, active: users.active })
      .from(users)
      .where(eq(users.id, parsed.data.csOwnerId))
      .limit(1);
    if (
      !owner ||
      !owner.active ||
      !["cs", "group_buy_cs", "cs_supervisor", "admin"].includes(owner.role)
    ) {
      return c.json(error("INVALID_CS_OWNER", "指定同事不是有效 CS。"), 422);
    }
    const actorId = c.get("user").id;
    await getDb().transaction(async (tx) => {
      await tx
        .update(workOrders)
        .set({
          csOwnerId: owner.id,
          status: order.status === "unassigned" ? "assigned" : order.status,
          updatedAt: new Date(),
        })
        .where(eq(workOrders.id, order.id));
      await tx.insert(notifications).values({
        userId: owner.id,
        title: "新工程安排",
        body: `工程單 ${order.number} 已安排給你。`,
        entityType: "work_order",
        entityId: order.id,
      });
      await tx.insert(auditLogs).values({
        actorId,
        action: "work_order_assigned",
        entityType: "work_order",
        entityId: order.id,
        before: { csOwnerId: order.csOwnerId },
        after: { csOwnerId: owner.id, csOwnerName: owner.name },
        requestId: c.get("requestId"),
      });
    });
    return c.json(await orderDetail(order.id));
  },
);

workOrdersRoute.patch(
  "/:id",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可修改。"), 409);
    }
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "工程資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const changes = Object.fromEntries(
      Object.entries(parsed.data).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(changes).length === 0) {
      return c.json(error("VALIDATION_ERROR", "沒有可更新欄位。"), 400);
    }
    const dateChanged =
      (parsed.data.startDate !== undefined && parsed.data.startDate !== order.startDate) ||
      (parsed.data.endDate !== undefined && parsed.data.endDate !== order.endDate);
    const updates: Record<string, unknown> = { ...parsed.data };
    delete updates.dateReason;
    if (dateChanged) {
      const history = Array.isArray(order.dateChanges) ? order.dateChanges : [];
      updates.dateChanges = [
        ...history,
        {
          start: order.startDate,
          end: order.endDate,
          newStart: parsed.data.startDate ?? order.startDate,
          newEnd: parsed.data.endDate ?? order.endDate,
          reason: parsed.data.dateReason,
          actorId: c.get("user").id,
          at: new Date().toISOString(),
        },
      ] as never;
    }
    await getDb()
      .update(workOrders)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(workOrders.id, order.id));
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_updated",
      entityType: "work_order",
      entityId: order.id,
      before: {
        startDate: order.startDate,
        endDate: order.endDate,
        notes: order.notes,
        status: order.status,
      },
      after: changes,
      requestId: c.get("requestId"),
    });
    return c.json(await orderDetail(order.id));
  },
);

workOrdersRoute.post(
  "/:id/complete",
  requireAuth,
  requireCapability("workorder.complete"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有完成此工程的權限。"), 403);
    }
    if (order.status === "completed") return c.json(order);
    if (["refunded", "partially_refunded", "voided"].includes(order.invoice.status)) {
      return c.json(error("INVOICE_CLOSED", "退款／退訂的發票不可完成工程。"), 409);
    }
    const [paid] = await getDb()
      .select({
        total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint`,
      })
      .from(payments)
      .where(
        and(
          eq(payments.invoiceId, order.invoice.id),
          eq(payments.status, "valid"),
        ),
      );
    const remaining = order.invoice.totalCents - Number(paid?.total ?? 0);
    let blocked = false;
    let alreadyCompleted = false;
    await getDb().transaction(async (tx) => {
      const [lockedInvoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, order.invoice.id))
        .for("update");
      if (
        !lockedInvoice ||
        lockedInvoice.status === "refunded" ||
        lockedInvoice.status === "partially_refunded" ||
        lockedInvoice.status === "voided"
      ) {
        blocked = true;
        return;
      }
      const [updatedOrder] = await tx
        .update(workOrders)
        .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(workOrders.id, order.id), sql`${workOrders.status} <> 'completed'`))
        .returning({ id: workOrders.id });
      if (!updatedOrder) {
        alreadyCompleted = true;
        return;
      }
      if (remaining <= 0) {
        await tx.update(workOrders)
          .set({ closedAt: new Date(), closedBy: c.get("user").id, updatedAt: new Date() })
          .where(eq(workOrders.id, order.id));
        await tx
          .update(invoices)
          .set({ status: "completed", updatedAt: new Date() })
          .where(
            and(
              eq(invoices.id, order.invoice.id),
              sql`${invoices.status} not in ('refunded','partially_refunded','voided')`,
            ),
          );
      }
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "work_order_completed",
        entityType: "work_order",
        entityId: order.id,
        after: { number: order.number, remainingCents: remaining, closed: remaining <= 0 },
        requestId: c.get("requestId"),
      });
      if (remaining > 0) {
        const recipientConditions = [eq(users.role, "cs_supervisor")];
        if (order.csOwnerId) recipientConditions.push(eq(users.id, order.csOwnerId));
        const recipients = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(or(...recipientConditions), eq(users.active, true)));
        if (recipients.length) {
          await tx.insert(notifications).values(
            recipients.map((recipient: { id: string }) => ({
              userId: recipient.id,
              title: "工程完成，請收尾數",
              body: `工程單 ${order.number} 已完成，尚餘 HK$${(remaining / 100).toFixed(2)}。請登記尾數收款。`,
              entityType: "work_order",
              entityId: order.id,
            })),
          );
        }
      }
    });
    if (blocked) {
      return c.json(error("INVOICE_CLOSED", "退款／退訂的發票不可完成工程。"), 409);
    }
    if (alreadyCompleted) return c.json(await orderDetail(order.id));
    return c.json(await orderDetail(order.id));
  },
);

workOrdersRoute.get(
  "/:id/assignments",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有查看此工程的權限。"), 403);
    }
    const rows = await getDb()
      .select()
      .from(workOrderAssignments)
      .where(eq(workOrderAssignments.workOrderId, order.id))
      .orderBy(desc(workOrderAssignments.createdAt));
    return c.json(rows);
  },
);

workOrdersRoute.post(
  "/:id/assignments",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可新增施工安排。"), 409);
    }
    const parsed = assignmentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "施工安排資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const [created] = await getDb()
      .insert(workOrderAssignments)
      .values({
        workOrderId: order.id,
        contractorId: parsed.data.contractorId,
        workerName: parsed.data.workerName,
        trade: parsed.data.trade,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        time: parsed.data.time,
        lineIds: parsed.data.lineIds ?? [],
        feeCents: parsed.data.feeCents,
        feeMode: parsed.data.feeMode,
        projectCommissionEnabled: parsed.data.projectCommissionEnabled,
        projectCommissionCents: parsed.data.projectCommissionCents,
        materialDeductionItem: parsed.data.materialDeductionItem,
        materialDeductionAmountCents: parsed.data.materialDeductionAmountCents ?? 0,
        notes: parsed.data.notes,
        createdBy: c.get("user").id,
      })
      .returning();
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_assignment_added",
      entityType: "work_order",
      entityId: order.id,
      after: { workerName: created.workerName, feeCents: created.feeCents },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

workOrdersRoute.delete(
  "/:id/assignments/:assignmentId",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可修改施工安排。"), 409);
    }
    const deleted = await getDb()
      .delete(workOrderAssignments)
      .where(
        and(
          eq(workOrderAssignments.id, c.req.param("assignmentId")),
          eq(workOrderAssignments.workOrderId, order.id),
        ),
      )
      .returning({ id: workOrderAssignments.id });
    if (!deleted[0]) return c.json(error("NOT_FOUND", "找不到施工安排。"), 404);
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_assignment_deleted",
      entityType: "work_order",
      entityId: order.id,
      before: { assignmentId: deleted[0].id },
      requestId: c.get("requestId"),
    });
    return c.json({ ok: true });
  },
);

workOrdersRoute.get(
  "/:id/deductions",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有查看此工程的權限。"), 403);
    }
    const rows = await getDb()
      .select()
      .from(workOrderDeductions)
      .where(eq(workOrderDeductions.workOrderId, order.id))
      .orderBy(desc(workOrderDeductions.createdAt));
    return c.json(rows);
  },
);

workOrdersRoute.post(
  "/:id/deductions",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可新增材料扣減。"), 409);
    }
    const parsed = deductionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "材料扣減資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const [created] = await getDb()
      .insert(workOrderDeductions)
      .values({
        workOrderId: order.id,
        name: parsed.data.name,
        amountCents: parsed.data.amountCents,
        notes: parsed.data.notes,
        createdBy: c.get("user").id,
      })
      .returning();
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_deduction_added",
      entityType: "work_order",
      entityId: order.id,
      after: { name: created.name, amountCents: created.amountCents },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

workOrdersRoute.delete(
  "/:id/deductions/:deductionId",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可修改材料扣減。"), 409);
    }
    const deleted = await getDb()
      .delete(workOrderDeductions)
      .where(
        and(
          eq(workOrderDeductions.id, c.req.param("deductionId")),
          eq(workOrderDeductions.workOrderId, order.id),
        ),
      )
      .returning({ id: workOrderDeductions.id });
    if (!deleted[0]) return c.json(error("NOT_FOUND", "找不到材料扣減。"), 404);
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_deduction_deleted",
      entityType: "work_order",
      entityId: order.id,
      before: { deductionId: deleted[0].id },
      requestId: c.get("requestId"),
    });
    return c.json({ ok: true });
  },
);

workOrdersRoute.get(
  "/:id/extra-works",
  requireAuth,
  requireCapability("workorder.read"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有查看此工程的權限。"), 403);
    }
    const rows = await getDb()
      .select()
      .from(workOrderExtraWorks)
      .where(eq(workOrderExtraWorks.workOrderId, order.id))
      .orderBy(desc(workOrderExtraWorks.createdAt));
    return c.json(rows);
  },
);

workOrdersRoute.post(
  "/:id/extra-works",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可新增額外工程。"), 409);
    }
    const parsed = extraWorkSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "額外工程資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const [created] = await getDb()
      .insert(workOrderExtraWorks)
      .values({
        workOrderId: order.id,
        kind: parsed.data.kind,
        name: parsed.data.name,
        resourceId: parsed.data.resourceId,
        supplierId: parsed.data.supplierId,
        category: parsed.data.category,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        time: parsed.data.time,
        notes: parsed.data.notes,
        priceCents: parsed.data.priceCents,
        createdBy: c.get("user").id,
      })
      .returning();
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_extra_work_added",
      entityType: "work_order",
      entityId: order.id,
      after: { name: created.name, priceCents: created.priceCents },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

workOrdersRoute.delete(
  "/:id/extra-works/:extraWorkId",
  requireAuth,
  requireCapability("workorder.update"),
  async (c) => {
    const order = await orderDetail(c.req.param("id"));
    if (!order) return c.json(error("NOT_FOUND", "找不到工程單。"), 404);
    if (!canSeeOrder(c.get("user"), order)) {
      return c.json(error("FORBIDDEN", "你沒有修改此工程的權限。"), 403);
    }
    if (order.status === "completed") {
      return c.json(error("WORK_ORDER_COMPLETED", "已完成的工程不可修改額外工程。"), 409);
    }
    const deleted = await getDb()
      .delete(workOrderExtraWorks)
      .where(
        and(
          eq(workOrderExtraWorks.id, c.req.param("extraWorkId")),
          eq(workOrderExtraWorks.workOrderId, order.id),
        ),
      )
      .returning({ id: workOrderExtraWorks.id });
    if (!deleted[0]) return c.json(error("NOT_FOUND", "找不到額外工程。"), 404);
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "work_order_extra_work_deleted",
      entityType: "work_order",
      entityId: order.id,
      before: { extraWorkId: deleted[0].id },
      requestId: c.get("requestId"),
    });
    return c.json({ ok: true });
  },
);

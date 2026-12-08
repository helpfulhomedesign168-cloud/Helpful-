import { Hono } from "hono";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  customers,
  customWorkRequests,
  invoiceLines,
  invoicePaymentPlan,
  invoiceVersions,
  invoices,
  numberSequences,
  payments,
  services,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { needsAdditionalInvoice } from "../customWorkDecision";
import { hasCapability } from "../permissions";
import { requireCapability } from "../guards";

const createSchema = z
  .object({
    workOrderId: z.string().uuid().optional(),
    invoiceId: z.string().uuid().optional(),
    invoiceLineId: z.string().uuid().optional(),
    description: z.string().trim().min(2).max(500),
    quantity: z.number().positive().max(10000),
    unit: z.string().trim().min(1).max(30),
  })
  .refine((value) => Boolean(value.workOrderId || (value.invoiceId && value.invoiceLineId)), {
    message: "需要工程單或 Invoice 項目。",
  });

const respondSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  priceCents: z.number().int().nonnegative().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const PLAN_DEFINITIONS: Record<string, Array<{ label: string; percentage: number }>> = {
  "group-buy": [{ label: "第一期訂金", percentage: 50 }, { label: "尾數", percentage: 50 }],
  "grant-80k": [{ label: "第一期訂金", percentage: 30 }, { label: "第二期訂金", percentage: 20 }, { label: "尾數", percentage: 50 }],
  "self-pay": [{ label: "第一期訂金", percentage: 30 }, { label: "第二期訂金", percentage: 20 }, { label: "工程中期款", percentage: 30 }, { label: "尾數", percentage: 20 }],
};
function buildPlan(categories: string[], totalCents: number) {
  const category = categories.includes("grant-80k") ? "grant-80k" : categories.includes("group-buy") ? "group-buy" : "self-pay";
  const rows = PLAN_DEFINITIONS[category];
  let used = 0;
  return rows.map((row, index) => {
    const amountCents = index === rows.length - 1 ? totalCents - used : Math.round((totalCents * row.percentage) / 100);
    used += amountCents;
    return { installment: index + 1, label: row.label, percentage: row.percentage, amountCents, cumulativeCents: used };
  });
}

async function addAdditionalInvoice(
  tx: Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0],
  source: typeof invoices.$inferSelect,
  request: typeof customWorkRequests.$inferSelect,
  priceCents: number,
  actorId: string,
) {
  const now = new Date();
  const period = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const [sequence] = await tx
    .insert(numberSequences)
    .values({ key: "invoice", period, nextValue: 2 })
    .onConflictDoUpdate({
      target: [numberSequences.key, numberSequences.period],
      set: { nextValue: sql`${numberSequences.nextValue} + 1` },
    })
    .returning({ nextValue: numberSequences.nextValue });
  const number = `DINV${period}${String(sequence.nextValue - 1).padStart(4, "0")}`;
  const [invoice] = await tx
    .insert(invoices)
    .values({
      number,
      customerId: source.customerId,
      status: "issued",
      currentVersion: 1,
      categories: source.categories,
      salesName: source.salesName,
      supervisorName: source.supervisorName,
      discountRate: source.discountRate,
      team: source.team,
      isAdditional: true,
      parentInvoiceId: source.id,
      totalCents: priceCents,
      validPaidCents: 0,
      createdBy: actorId,
    })
    .returning();
  const [version] = await tx
    .insert(invoiceVersions)
    .values({
      invoiceId: invoice.id,
      versionNo: 1,
      reason: "自訂工程後加單",
      createdBy: actorId,
      snapshot: { parentInvoiceId: source.id, customWorkRequestId: request.id },
    })
    .returning();
  const [line] = await tx
    .insert(invoiceLines)
    .values({
      versionId: version.id,
      name: `自訂：${request.description}`,
      quantity: request.quantity,
      unit: request.unit,
      unitPriceCents: Math.round(priceCents / Number(request.quantity)),
      amountCents: priceCents,
      sortOrder: 0,
      metadata: { customWorkRequestId: request.id },
    })
    .returning();
  await tx.insert(invoicePaymentPlan).values(
    buildPlan(source.categories, priceCents).map((row) => ({ invoiceId: invoice.id, ...row })),
  );
  return { invoiceId: invoice.id, invoiceLineId: line.id };
}

export const customWorkRoute = new Hono<AppEnv>();

async function resolveRequest(row: typeof customWorkRequests.$inferSelect) {
  let invoiceId = row.invoiceId;
  let orderNumber: string | null = null;
  if (row.workOrderId) {
    const [order] = await getDb()
      .select({ number: workOrders.number, invoiceId: workOrders.invoiceId })
      .from(workOrders)
      .where(eq(workOrders.id, row.workOrderId))
      .limit(1);
    orderNumber = order?.number ?? null;
    invoiceId = invoiceId ?? order?.invoiceId ?? null;
  }
  if (!invoiceId) {
    return { ...row, orderNumber, invoiceNumber: null, customerName: null };
  }
  const [invoice] = await getDb()
    .select({ number: invoices.number, customerName: customers.name, salesName: invoices.salesName })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  return {
    ...row,
    orderNumber,
    invoiceNumber: invoice?.number ?? null,
    customerName: invoice?.customerName ?? null,
    salesName: invoice?.salesName ?? null,
  };
}

customWorkRoute.get("/", requireAuth, requireCapability("workorder.read"), async (c) => {
  let rows = await getDb()
    .select()
    .from(customWorkRequests)
    .orderBy(desc(customWorkRequests.requestedAt));
  if (c.get("user").role === "cs") {
    const owned = await getDb()
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(eq(workOrders.csOwnerId, c.get("user").id));
    const allowed = new Set(owned.map((row) => row.id));
    rows = rows.filter((row) => row.workOrderId && allowed.has(row.workOrderId));
  }
  return c.json(await Promise.all(rows.map(resolveRequest)));
});

customWorkRoute.post(
  "/",
  requireAuth,
  requireCapability("custom_work.create"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "自訂工程資料不正確。" } }, 400);
    }
    let workOrderId: string | null = null;
    let invoiceId: string | null = parsed.data.invoiceId ?? null;
    let invoiceLineId: string | null = parsed.data.invoiceLineId ?? null;
    if (parsed.data.workOrderId) {
      const [order] = await getDb()
        .select({ id: workOrders.id, invoiceId: workOrders.invoiceId, csOwnerId: workOrders.csOwnerId })
        .from(workOrders)
        .where(eq(workOrders.id, parsed.data.workOrderId))
        .limit(1);
      if (!order) return c.json({ error: { code: "NOT_FOUND", message: "找不到工程單。" } }, 404);
      if (c.get("user").role === "cs" && order.csOwnerId !== c.get("user").id) {
        return c.json({ error: { code: "FORBIDDEN", message: "你只可為自己的工程單提交自訂工程。" } }, 403);
      }
      if (invoiceId && invoiceId !== order.invoiceId) {
        return c.json({ error: { code: "INVOICE_MISMATCH", message: "Invoice 與工程單不一致。" } }, 422);
      }
      workOrderId = order.id;
      invoiceId = order.invoiceId;
    }
    if (
      !workOrderId &&
      !["invoice_clerk", "admin_staff", "admin"].includes(c.get("user").role)
    ) {
      return c.json(
        { error: { code: "FORBIDDEN", message: "只有開單／行政角色可以直接用 Invoice 提交自訂工程。" } },
        403,
      );
    }
    if (invoiceId) {
      const [invoice] = await getDb()
        .select({ id: invoices.id })
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .limit(1);
      if (!invoice) return c.json({ error: { code: "NOT_FOUND", message: "找不到發票。" } }, 404);
      if (invoiceLineId) {
        const [line] = await getDb()
          .select({ id: invoiceLines.id })
          .from(invoiceLines)
          .innerJoin(invoiceVersions, eq(invoiceLines.versionId, invoiceVersions.id))
          .where(and(eq(invoiceLines.id, invoiceLineId), eq(invoiceVersions.invoiceId, invoiceId)))
          .limit(1);
        if (!line) {
          return c.json({ error: { code: "INVALID_LINE", message: "此項目不屬於該發票。" } }, 422);
        }
      }
    }
    const [created] = await getDb()
      .insert(customWorkRequests)
      .values({
        workOrderId,
        invoiceId,
        invoiceLineId,
        description: parsed.data.description,
        quantity: String(parsed.data.quantity),
        unit: parsed.data.unit,
        requestedBy: c.get("user").id,
      })
      .returning();
    return c.json(await resolveRequest(created), 201);
  },
);

customWorkRoute.patch(
  "/:id/respond",
  requireAuth,
  requireCapability("workorder.assign"),
  async (c) => {
    const parsed = respondSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "審批資料不正確。" } }, 400);
    }
    if (
      parsed.data.status === "approved" &&
      !hasCapability(c.get("user").role, "custom_work.approve_invoice")
    ) {
      return c.json({ error: { code: "FORBIDDEN", message: "你沒有批核自訂工程並寫入 Invoice 的權限。" } }, 403);
    }
    const outcome = await getDb().transaction(async (tx) => {
      const [request] = await tx
        .select()
        .from(customWorkRequests)
        .where(eq(customWorkRequests.id, c.req.param("id")))
        .for("update");
      if (!request) return { status: 404, body: { error: { code: "NOT_FOUND", message: "找不到自訂工程。" } } };
      if (request.status !== "pending") {
        return { status: 409, body: { error: { code: "ALREADY_RESPONDED", message: "此申請已處理。" } } };
      }
      if (parsed.data.status === "approved" && request.requestedBy === c.get("user").id) {
        return { status: 403, body: { error: { code: "SELF_APPROVAL_FORBIDDEN", message: "不可以批核自己提交的自訂工程。" } } };
      }
      if (request.workOrderId) {
        const [linkedOrder] = await tx
          .select({ invoiceId: workOrders.invoiceId })
          .from(workOrders)
          .where(eq(workOrders.id, request.workOrderId))
          .limit(1);
        if (!linkedOrder || linkedOrder.invoiceId !== request.invoiceId) {
          return { status: 422, body: { error: { code: "INVOICE_MISMATCH", message: "自訂工程與工程單的 Invoice 不一致。" } } };
        }
      }
      let addedInvoiceLineId: string | null = null;
      let additionalInvoiceId: string | null = null;
      let approvedVersionNo: number | null = null;
      if (parsed.data.status === "approved" && request.invoiceId) {
        const priceCents = parsed.data.priceCents ?? 0;
        if (priceCents <= 0) {
          return { status: 422, body: { error: { code: "PRICE_REQUIRED", message: "批核自訂工程需要填寫價錢。" } } };
        }
        const [invoice] = await tx
          .select()
          .from(invoices)
          .where(eq(invoices.id, request.invoiceId))
          .for("update");
        if (!invoice) return { status: 404, body: { error: { code: "NOT_FOUND", message: "找不到發票。" } } };
        if (["refunded", "partially_refunded", "voided"].includes(invoice.status)) {
          return { status: 409, body: { error: { code: "INVOICE_CLOSED", message: "已關閉的發票不可加入自訂工程。" } } };
        }
        const [paymentCount] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(payments)
          .where(and(eq(payments.invoiceId, invoice.id), sql`${payments.status} in ('valid','pending')`));
        if (needsAdditionalInvoice(invoice.status, Number(paymentCount?.count ?? 0) > 0)) {
          const created = await addAdditionalInvoice(tx, invoice, request, priceCents, c.get("user").id);
          addedInvoiceLineId = created.invoiceLineId;
          additionalInvoiceId = created.invoiceId;
        } else {
          const [baseVersion] = await tx
            .select()
            .from(invoiceVersions)
            .where(and(eq(invoiceVersions.invoiceId, invoice.id), eq(invoiceVersions.versionNo, invoice.currentVersion)))
            .limit(1);
          if (!baseVersion) {
            return { status: 409, body: { error: { code: "INVOICE_VERSION_NOT_FOUND", message: "找不到發票版本。" } } };
          }
          const baseLines = await tx
            .select()
            .from(invoiceLines)
            .where(eq(invoiceLines.versionId, baseVersion.id))
            .orderBy(invoiceLines.sortOrder, invoiceLines.id);
          const versionNo = invoice.currentVersion + 1;
          const [version] = await tx
            .insert(invoiceVersions)
            .values({
              invoiceId: invoice.id,
              versionNo,
              reason: "自訂工程批核",
              createdBy: c.get("user").id,
              snapshot: {
                ...(baseVersion.snapshot ?? {}),
                customWorkRequestId: request.id,
                beforeVersion: invoice.currentVersion,
              },
            })
            .returning();
          if (baseLines.length) {
            await tx.insert(invoiceLines).values(
              baseLines.map((line, index) => ({
                versionId: version.id,
                serviceId: line.serviceId,
                name: line.name,
                position: line.position,
                quantity: line.quantity,
                unit: line.unit,
                unitPriceCents: line.unitPriceCents,
                amountCents: line.amountCents,
                sortOrder: index,
                productStyleText: line.productStyleText,
                costSnapshot: line.costSnapshot,
                metadata: line.metadata,
              })),
            );
          }
          const quantity = Number(request.quantity);
          const [line] = await tx
            .insert(invoiceLines)
            .values({
              versionId: version.id,
              name: `自訂：${request.description}`,
              quantity: request.quantity,
              unit: request.unit,
              unitPriceCents: Math.round(priceCents / quantity),
              amountCents: priceCents,
              sortOrder: baseLines.length,
              metadata: { customWorkRequestId: request.id },
            })
            .returning();
          addedInvoiceLineId = line.id;
          approvedVersionNo = versionNo;
          const newTotal = invoice.totalCents + priceCents;
          await tx.update(invoices).set({ totalCents: newTotal, currentVersion: versionNo, updatedAt: new Date() }).where(eq(invoices.id, invoice.id));
          const plan = await tx.select({ id: invoicePaymentPlan.id }).from(invoicePaymentPlan).where(eq(invoicePaymentPlan.invoiceId, invoice.id)).limit(1);
          if (plan[0]) {
            await tx.delete(invoicePaymentPlan).where(eq(invoicePaymentPlan.invoiceId, invoice.id));
            await tx.insert(invoicePaymentPlan).values(buildPlan(invoice.categories, newTotal).map((row) => ({ invoiceId: invoice.id, ...row })));
          }
        }
      }
      const [updated] = await tx
        .update(customWorkRequests)
        .set({
          status: parsed.data.status,
          priceCents: parsed.data.priceCents,
          notes: parsed.data.notes,
          addedInvoiceLineId,
          additionalInvoiceId,
          respondedBy: c.get("user").id,
          respondedAt: new Date(),
        })
        .where(eq(customWorkRequests.id, request.id))
        .returning();
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "custom_work_responded",
        entityType: "custom_work_request",
        entityId: request.id,
        after: { ...parsed.data, addedInvoiceLineId, additionalInvoiceId, invoiceVersion: approvedVersionNo },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

customWorkRoute.post(
  "/:id/catalog",
  requireAuth,
  requireCapability("catalog.manage"),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const category = typeof body?.category === "string" ? body.category.trim() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const details = typeof body?.details === "string" ? body.details.trim() : "";
    if (!category || !name) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "請填寫分類及工程名稱。" } }, 400);
    }
    const [request] = await getDb()
      .select()
      .from(customWorkRequests)
      .where(eq(customWorkRequests.id, c.req.param("id")))
      .limit(1);
    if (!request) return c.json({ error: { code: "NOT_FOUND", message: "找不到自訂工程。" } }, 404);
    if (request.status !== "approved" || !request.priceCents || request.priceCents <= 0) {
      return c.json({ error: { code: "NOT_APPROVED", message: "需要先批核價錢才可加入價目表。" } }, 422);
    }
    if (request.catalogServiceId) {
      return c.json({ error: { code: "ALREADY_ADDED", message: "此自訂工程已加入價目表。" } }, 409);
    }
    const sequence = await getDb()
      .select({ count: sql<number>`count(*)::int` })
      .from(services);
    let code = `CW${String((sequence[0]?.count ?? 0) + 1).padStart(4, "0")}`;
    const existing = await getDb().select({ id: services.id }).from(services).where(eq(services.code, code)).limit(1);
    if (existing[0]) code = `CW${Date.now().toString().slice(-6)}`;
    const [created] = await getDb()
      .insert(services)
      .values({
        code,
        name,
        category,
        unit: request.unit || "項",
        priceCents: request.priceCents,
        measure: "fixed",
        costMode: "ratio",
        published: true,
        metadata: {
          scope: "",
          details: details || "由自訂工程請示加入",
          needsProductStyle: false,
          minQty: 0,
          minAmount: 0,
          minScope: "line",
          linkedServiceIds: [],
        },
      })
      .returning();
    await getDb()
      .update(customWorkRequests)
      .set({ catalogServiceId: created.id })
      .where(eq(customWorkRequests.id, request.id));
    await getDb().insert(auditLogs).values({
      actorId: c.get("user").id,
      action: "custom_work_added_to_catalog",
      entityType: "custom_work_request",
      entityId: request.id,
      after: { serviceId: created.id, code: created.code },
      requestId: c.get("requestId"),
    });
    return c.json(created, 201);
  },
);

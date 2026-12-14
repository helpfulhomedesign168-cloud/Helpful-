import { Hono } from "hono";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  files,
  invoicePaymentPlan,
  invoiceVersions,
  invoices,
  municipalOrders,
  notifications,
  numberSequences,
  payments,
  receipts,
  users,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { signedPaymentProof } from "../storage";
import { workOrderReleaseCents, workOrderReleaseRate } from "../releaseThreshold";
import { workOrderNumberFromInvoice } from "../workOrderNumber";
import { ensureMunicipalOrder } from "../municipalOrder";

const paymentSchema = z.object({
  installment: z.number().int().min(1).max(20),
  amountCents: z.number().int().positive(),
  method: z.enum(["cash", "fps", "transfer", "cheque", "na"]),
  paymentAccount: z.string().trim().max(120).optional(),
  custody: z.enum(["company", "sales"]).default("company"),
  cleared: z.boolean().optional().default(false),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reference: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
  proofFileId: z.string().uuid().optional(),
  confirm: z.boolean().default(false),
});

const paymentUpdateSchema = z.object({
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  method: z.enum(["cash", "fps", "transfer", "cheque", "na"]).optional(),
  paymentAccount: z.string().trim().max(120).nullable().optional(),
  reference: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  proofFileId: z.string().uuid().nullable().optional(),
});

const error = (code: string, message: string) => ({
  error: { code, message },
});

async function allocateNumber(
  tx: any,
  key: string,
  period: string,
  pad: number,
) {
  const [sequence] = await tx
    .insert(numberSequences)
    .values({ key, period, nextValue: 2 })
    .onConflictDoUpdate({
      target: [numberSequences.key, numberSequences.period],
      set: { nextValue: sql`${numberSequences.nextValue} + 1` },
    })
    .returning({ nextValue: numberSequences.nextValue });
  return String(sequence.nextValue - 1).padStart(pad, "0");
}

async function applyValidPayment(
  tx: any,
  invoiceId: string,
  actorId: string,
  requestId?: string,
) {
  const [invoice] = await tx
    .select()
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .for("update");
  if (!invoice) throw new Error("INVOICE_NOT_FOUND");
  const [totals] = await tx
    .select({
      valid: sql<number>`coalesce(sum(case when ${payments.status} = 'valid' then ${payments.amountCents} else 0 end), 0)::bigint`,
    })
    .from(payments)
    .where(eq(payments.invoiceId, invoiceId));
  const validPaidCents = Number(totals?.valid ?? 0);
  const releaseRate = workOrderReleaseRate(invoice.categories);
  const threshold = workOrderReleaseCents(invoice.categories, invoice.totalCents);
  let status = invoice.status;
  let order = (
    await tx
      .select()
      .from(workOrders)
      .where(eq(workOrders.invoiceId, invoiceId))
      .limit(1)
  )[0];

  if (order?.status === "completed") {
    status = "completed";
  } else if (validPaidCents >= invoice.totalCents) {
    status = "paid";
  } else if (order) {
    status = "released";
  } else if (validPaidCents > 0) {
    status = "partially_paid";
  } else {
    status = "issued";
  }
  if (!order && validPaidCents >= threshold) {
    const [version] = await tx
      .select()
      .from(invoiceVersions)
      .where(
        and(
          eq(invoiceVersions.invoiceId, invoiceId),
          eq(invoiceVersions.versionNo, invoice.currentVersion),
        ),
      )
      .limit(1);
    if (!version) throw new Error("INVOICE_VERSION_NOT_FOUND");
    const now = new Date();
    const workOrderNumber = workOrderNumberFromInvoice(invoice.number) ?? `D${String(now.getFullYear()).slice(2)}${String(await allocateNumber(tx, "work_order", String(now.getFullYear()).slice(2), 5))}`;
    // Only a pure group-buy invoice goes straight to the single group-buy CS.
    const pureGroupBuy = invoice.categories.length === 1 && invoice.categories[0] === "group-buy";
    const [groupBuyCs] = pureGroupBuy
      ? await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, "group_buy_cs"), eq(users.active, true)))
          .limit(1)
      : [];
    const [createdOrder] = await tx
      .insert(workOrders)
      .values({
        number: workOrderNumber,
        invoiceId,
        versionId: version.id,
        status: groupBuyCs ? "assigned" : "unassigned",
        csOwnerId: groupBuyCs?.id ?? null,
        releasedAt: now,
      })
      .returning();
    order = createdOrder;
    status = validPaidCents >= invoice.totalCents ? "paid" : "released";

    await ensureMunicipalOrder(tx, invoice, createdOrder.id);
    const supervisors = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "cs_supervisor"), eq(users.active, true)));
    if (supervisors.length) {
      await tx.insert(notifications).values(
        supervisors.map((supervisor: { id: string }) => ({
          userId: supervisor.id,
          title: groupBuyCs ? "新團購工程單已安排" : "新工程單待分配",
          body: groupBuyCs
            ? `發票 ${invoice.number} 已收足 ${(releaseRate * 100).toFixed(0)}%，工程單 ${createdOrder.number} 已安排給團購CS。`
            : `發票 ${invoice.number} 已收足 ${(releaseRate * 100).toFixed(0)}%，工程單 ${createdOrder.number} 待安排。`,
          entityType: "work_order",
          entityId: createdOrder.id,
        })),
      );
    }
    if (groupBuyCs) {
      await tx.insert(notifications).values({
        userId: groupBuyCs.id,
        title: "新團購工程單",
        body: `發票 ${invoice.number} 已收足 ${(releaseRate * 100).toFixed(0)}%，工程單 ${createdOrder.number} 已安排給你。`,
        entityType: "work_order",
        entityId: createdOrder.id,
      });
    }
  }

  await tx
    .update(invoices)
    .set({ validPaidCents, status, updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId));

  await tx.insert(auditLogs).values({
    actorId,
    action: "payment_applied",
    entityType: "invoice",
    entityId: invoiceId,
    after: {
      validPaidCents,
      status,
      workOrderId: order?.id ?? null,
    },
    requestId,
  });
  return { invoice: { ...invoice, validPaidCents, status }, order };
}

async function invoiceOr404(invoiceId: string) {
  const [invoice] = await getDb()
    .select()
    .from(invoices)
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  return invoice;
}

export const paymentsRoute = new Hono<AppEnv>();

paymentsRoute.get(
  "/:invoiceId/payments",
  requireAuth,
  requireCapability("payment.read"),
  async (c) => {
    const rows = await getDb()
      .select({ payment: payments, proof: files })
      .from(payments)
      .leftJoin(files, eq(payments.proofFileId, files.id))
      .where(eq(payments.invoiceId, c.req.param("invoiceId")))
      .orderBy(desc(payments.createdAt));
    return c.json(
      await Promise.all(
        rows.map(async ({ payment, proof }) => {
          const { idempotencyKey: _idempotencyKey, idempotencyHash: _idempotencyHash, ...publicPayment } = payment;
          return {
          ...publicPayment,
          proofFilename: proof?.filename ?? null,
          proofUrl: proof
            ? await signedPaymentProof(proof.storageKey).catch(() => null)
            : null,
          };
        }),
      ),
    );
  },
);

paymentsRoute.post(
  "/:invoiceId/payments",
  requireAuth,
  requireCapability("payment.register"),
  async (c) => {
    const parsed = paymentSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "付款資料不完整或不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const actor = c.get("user");
    const invoiceId = c.req.param("invoiceId");
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
    const idempotencyHash = idempotencyKey
      ? createHash("sha256")
          .update(JSON.stringify({
            invoiceId,
            amountCents: parsed.data.amountCents,
            installment: parsed.data.installment,
            method: parsed.data.method,
            custody: parsed.data.custody,
            cleared: parsed.data.confirm || parsed.data.cleared,
            confirm: parsed.data.confirm,
            paidAt: parsed.data.paidAt,
            reference: parsed.data.reference ?? null,
            notes: parsed.data.notes ?? null,
            proofFileId: parsed.data.proofFileId ?? null,
            actorId: actor.id,
          }))
          .digest("hex")
      : null;
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) {
        return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉。") };
      }
      if (idempotencyKey) {
        const [existing] = await tx
          .select()
          .from(payments)
          .where(eq(payments.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existing) {
          if (existing.invoiceId !== invoice.id) {
            return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他發票。") };
          }
          if (!existing.idempotencyHash) {
            return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 為舊記錄，請使用新 key。") };
          }
          if (existing.idempotencyHash !== idempotencyHash) {
            return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於不同付款內容。") };
          }
          return { status: 200, body: existing };
        }
      }
      if (parsed.data.confirm && parsed.data.method !== "cash" && !parsed.data.cleared) {
        return { status: 422, body: error("NOT_CLEARED", "請先確認款項已到帳。") };
      }
      const plan = await tx
        .select()
        .from(invoicePaymentPlan)
        .where(eq(invoicePaymentPlan.invoiceId, invoice.id))
        .orderBy(invoicePaymentPlan.installment);
      if (plan.length) {
        const stage = plan.find((row) => row.installment === parsed.data.installment);
        if (!stage) return { status: 422, body: error("INVALID_INSTALLMENT", "此發票沒有這個期數。") };
        const priorDueCents = plan
          .filter((row) => row.installment < stage.installment)
          .reduce((sum, row) => sum + row.amountCents, 0);
        const [validTotal] = await tx
          .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint` })
          .from(payments)
          .where(and(eq(payments.invoiceId, invoice.id), eq(payments.status, "valid")));
        if (Number(validTotal?.total ?? 0) < priorDueCents) {
          return { status: 422, body: error("PRIOR_INSTALLMENT_UNPAID", "請先收足上一期款項。") };
        }
      }
      const [occupied] = await tx
        .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint` })
        .from(payments)
        .where(
          and(
            eq(payments.invoiceId, invoice.id),
            sql`${payments.status} in ('valid','pending')`,
          ),
        );
      if (Number(occupied?.total ?? 0) + parsed.data.amountCents > invoice.totalCents) {
        return { status: 422, body: error("PAYMENT_EXCEEDS_TOTAL", "付款金額超過發票總額。") };
      }
      if (parsed.data.proofFileId) {
        const [proof] = await tx
          .select({ id: files.id })
          .from(files)
          .where(and(
            eq(files.id, parsed.data.proofFileId),
            eq(files.ownerType, "invoice"),
            eq(files.ownerId, invoice.id),
          ))
          .limit(1);
        if (!proof) {
          return { status: 422, body: error("INVALID_PROOF", "付款證明不屬於此發票。") };
        }
      }
      const [version] = await tx
        .select()
        .from(invoiceVersions)
        .where(
          and(
            eq(invoiceVersions.invoiceId, invoice.id),
            eq(invoiceVersions.versionNo, invoice.currentVersion),
          ),
        )
        .limit(1);
      if (!version) return { status: 409, body: error("INVOICE_VERSION_NOT_FOUND", "找不到發票版本。") };
      const [payment] = await tx
        .insert(payments)
        .values({
          invoiceId: invoice.id,
          versionId: version.id,
          installment: parsed.data.installment,
          amountCents: parsed.data.amountCents,
          method: parsed.data.method,
          paymentAccount: parsed.data.paymentAccount,
          custody: parsed.data.custody,
          cleared: parsed.data.confirm || parsed.data.cleared,
          status: parsed.data.confirm ? "valid" : "pending",
          paidAt: parsed.data.paidAt,
          reference: parsed.data.reference,
          notes: parsed.data.notes,
          proofFileId: parsed.data.proofFileId,
          createdBy: actor.id,
          validatedBy: parsed.data.confirm ? actor.id : null,
          validatedAt: parsed.data.confirm ? new Date() : null,
          idempotencyKey,
          idempotencyHash,
        })
        .onConflictDoNothing({ target: payments.idempotencyKey })
        .returning();
      if (!payment && idempotencyKey) {
        const [existing] = await tx
          .select()
          .from(payments)
          .where(eq(payments.idempotencyKey, idempotencyKey))
          .limit(1);
        if (!existing) return { status: 409, body: error("IDEMPOTENCY_CONFLICT", "重複付款。") };
        if (existing.invoiceId !== invoice.id) {
          return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他發票。") };
        }
        if (!existing.idempotencyHash) {
          return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 為舊記錄，請使用新 key。") };
        }
        if (existing.idempotencyHash !== idempotencyHash) {
          return { status: 409, body: error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於不同付款內容。") };
        }
        return { status: 200, body: existing };
      }
      if (!payment) return { status: 409, body: error("PAYMENT_NOT_CREATED", "未能建立付款。") };
      if (parsed.data.confirm) {
        await applyValidPayment(tx, invoice.id, actor.id, c.get("requestId"));
      }
      return { status: 201, body: payment };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

paymentsRoute.patch(
  "/:invoiceId/payments/:paymentId",
  requireAuth,
  requireCapability("payment.register"),
  async (c) => {
    const invoiceId = c.req.param("invoiceId");
    const paymentId = c.req.param("paymentId");
    const parsed = paymentUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "付款修改資料不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) {
        return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉。") };
      }
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.invoiceId, invoiceId)))
        .for("update");
      if (!payment) return { status: 404, body: error("NOT_FOUND", "找不到付款。") };
      if (!["valid", "pending"].includes(payment.status)) {
        return { status: 409, body: error("INVALID_PAYMENT_STATE", "只有已登記或待核對的付款可以修改。") };
      }
      if (parsed.data.proofFileId) {
        const [proof] = await tx
          .select({ id: files.id })
          .from(files)
          .where(and(
            eq(files.id, parsed.data.proofFileId),
            eq(files.ownerType, "invoice"),
            eq(files.ownerId, invoiceId),
          ))
          .limit(1);
        if (!proof) return { status: 422, body: error("INVALID_PROOF", "付款證明不屬於此發票。") };
      }
      const changes: Record<string, unknown> = {};
      if (parsed.data.paidAt !== undefined) changes.paidAt = parsed.data.paidAt;
      if (parsed.data.method !== undefined) changes.method = parsed.data.method;
      if (parsed.data.paymentAccount !== undefined) changes.paymentAccount = parsed.data.paymentAccount;
      if (parsed.data.reference !== undefined) changes.reference = parsed.data.reference;
      if (parsed.data.notes !== undefined) changes.notes = parsed.data.notes;
      if (parsed.data.proofFileId !== undefined) changes.proofFileId = parsed.data.proofFileId;
      if (!Object.keys(changes).length) return { status: 400, body: error("NO_CHANGES", "沒有修改任何付款資料。") };
      const [updated] = await tx
        .update(payments)
        .set(changes)
        .where(eq(payments.id, paymentId))
        .returning();
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "payment_updated",
        entityType: "payment",
        entityId: paymentId,
        before: {
          paidAt: payment.paidAt,
          method: payment.method,
          reference: payment.reference,
          notes: payment.notes,
          proofFileId: payment.proofFileId,
        },
        after: changes,
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

paymentsRoute.post(
  "/:invoiceId/payments/:paymentId/validate",
  requireAuth,
  requireCapability("payment.validate"),
  async (c) => {
    const invoiceId = c.req.param("invoiceId");
    const paymentId = c.req.param("paymentId");
    const body = await c.req.json().catch(() => null);
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) {
        return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉。") };
      }
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.invoiceId, invoiceId)))
        .for("update");
      if (!payment) return { status: 404, body: error("NOT_FOUND", "找不到付款。") };
      if (payment.status !== "pending") {
        return { status: 409, body: error("INVALID_PAYMENT_STATE", "此付款不是待核對狀態。") };
      }
      const cleared = body?.cleared === true || payment.method === "cash";
      if (payment.method !== "cash" && !cleared) {
        return { status: 422, body: error("NOT_CLEARED", "請先確認款項已到帳。") };
      }
      const [updated] = await tx
        .update(payments)
        .set({
          status: "valid",
          cleared: true,
          validatedBy: c.get("user").id,
          validatedAt: new Date(),
        })
        .where(eq(payments.id, paymentId))
        .returning();
      await applyValidPayment(tx, invoiceId, c.get("user").id, c.get("requestId"));
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

paymentsRoute.post(
  "/:invoiceId/payments/:paymentId/reject",
  requireAuth,
  requireCapability("payment.validate"),
  async (c) => {
    const invoiceId = c.req.param("invoiceId");
    const paymentId = c.req.param("paymentId");
    const body = await c.req.json().catch(() => null);
    const notes = typeof body?.notes === "string" ? body.notes.trim() : "";
    if (!notes) {
      return c.json(error("VALIDATION_ERROR", "請填寫退回原因。"), 400);
    }
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.invoiceId, invoiceId)))
        .for("update");
      if (!payment) return { status: 404, body: error("NOT_FOUND", "找不到付款。") };
      if (payment.status !== "pending") {
        return { status: 409, body: error("INVALID_PAYMENT_STATE", "此付款不是待核對狀態。") };
      }
      const [updated] = await tx
        .update(payments)
        .set({ status: "rejected", notes, validatedBy: c.get("user").id, validatedAt: new Date() })
        .where(and(eq(payments.id, paymentId), eq(payments.status, "pending")))
        .returning();
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "payment_rejected",
        entityType: "payment",
        entityId: paymentId,
        after: { notes },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

paymentsRoute.post(
  "/:invoiceId/payments/:paymentId/receipt",
  requireAuth,
  requireCapability("receipt.issue"),
  async (c) => {
    const invoiceId = c.req.param("invoiceId");
    const paymentId = c.req.param("paymentId");
    const body = await c.req.json().catch(() => null);
    const issuedAtInput = typeof body?.issuedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.issuedAt) ? body.issuedAt : null;
    const issuedAt = issuedAtInput ? new Date(`${issuedAtInput}T12:00:00+08:00`) : new Date();
    const [payment] = await getDb()
      .select()
      .from(payments)
      .where(and(eq(payments.id, paymentId), eq(payments.invoiceId, invoiceId)))
      .limit(1);
    if (!payment) return c.json(error("NOT_FOUND", "找不到付款。"), 404);
    if (payment.status !== "valid") {
      return c.json(error("PAYMENT_NOT_VALID", "未確認的付款不可出收據。"), 409);
    }
    const existing = await getDb()
      .select()
      .from(receipts)
      .where(eq(receipts.paymentId, paymentId))
      .limit(1);
    if (existing[0]) return c.json(existing[0], 200);
    let receipt: any;
    await getDb().transaction(async (tx) => {
      const now = new Date();
      const period = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}`;
      const seq = await allocateNumber(tx, "receipt", period, 4);
      const [created] = await tx
        .insert(receipts)
        .values({
          number: `R-${period}-${seq}`,
          paymentId,
          amountCents: payment.amountCents,
          issuedBy: c.get("user").id,
          issuedAt,
        })
        .returning();
      receipt = created;
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "receipt_issued",
        entityType: "payment",
        entityId: paymentId,
        after: { receiptNumber: created.number, amountCents: payment.amountCents },
        requestId: c.get("requestId"),
      });
    });
    return c.json(receipt, 201);
  },
);

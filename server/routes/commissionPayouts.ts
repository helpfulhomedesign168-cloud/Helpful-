import { Hono } from "hono";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  cancellationCases,
  commissionEntries,
  commissionPayouts,
  expenses,
  invoices,
  payments,
  users,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { commissionRowsForMonth, UnallocatedReversalError } from "../commissionLedger";
import { buildCommissionAdjustmentRows, mergeAdjustmentBaseline } from "../commissionAdjustment";
import { hktDate, isValidMonth } from "../accounting";

const createSchema = z.object({
  period: z.string().refine(isValidMonth, "月份格式不正確。"),
  basis: z.enum(["invoice", "collected"]),
});

const error = (code: string, message: string) => ({ error: { code, message } });
const dbCode = (error: unknown) => {
  const direct = (error as { code?: string }).code;
  const cause = (error as { cause?: { code?: string } }).cause?.code;
  return direct ?? cause;
};

async function payoutDetail(id: string) {
  const db = getDb();
  const [payout] = await db
    .select({
      id: commissionPayouts.id,
      period: commissionPayouts.period,
      basis: commissionPayouts.basis,
      status: commissionPayouts.status,
      totalCommissionCents: commissionPayouts.totalCommissionCents,
      totalReversalCents: commissionPayouts.totalReversalCents,
      totalNetCents: commissionPayouts.totalNetCents,
      adjustmentOfId: commissionPayouts.adjustmentOfId,
      createdBy: commissionPayouts.createdBy,
      approvedBy: commissionPayouts.approvedBy,
      approvedAt: commissionPayouts.approvedAt,
      paidAt: commissionPayouts.paidAt,
      createdAt: commissionPayouts.createdAt,
    })
    .from(commissionPayouts)
    .where(eq(commissionPayouts.id, id))
    .limit(1);
  if (!payout) return null;
  const [createdByUser] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, payout.createdBy))
    .limit(1);
  const [approvedByUser] = payout.approvedBy
    ? await db.select({ name: users.name }).from(users).where(eq(users.id, payout.approvedBy)).limit(1)
    : [];
  const entries = await db
    .select({
      id: commissionEntries.id,
      invoiceId: commissionEntries.invoiceId,
      invoiceNumber: invoices.number,
      beneficiaryName: commissionEntries.beneficiaryName,
      role: commissionEntries.role,
      rate: commissionEntries.rate,
      baseCents: commissionEntries.baseCents,
      commissionCents: commissionEntries.commissionCents,
      reversalCents: commissionEntries.reversalCents,
      netCommissionCents: commissionEntries.netCommissionCents,
      status: commissionEntries.status,
    })
    .from(commissionEntries)
    .innerJoin(invoices, eq(commissionEntries.invoiceId, invoices.id))
    .where(eq(commissionEntries.payoutId, id))
    .orderBy(commissionEntries.beneficiaryName, commissionEntries.role);
  return {
    ...payout,
    createdByName: createdByUser?.name ?? null,
    approvedByName: approvedByUser?.name ?? null,
    entries,
  };
}

async function setSerializable(tx: any) {
  await tx.execute(sql`set transaction isolation level serializable`);
}

async function runSerializableOutcome<T>(fn: (tx: any) => Promise<T>): Promise<T> {
  try {
    return await getDb().transaction(async (tx) => {
      await setSerializable(tx);
      return fn(tx);
    });
  } catch (caught) {
    if (dbCode(caught) === "40001") {
      return {
        status: 409,
        body: error("PAYOUT_CONFLICT", "佣金資料同時被更新，請重試。"),
      } as T;
    }
    throw caught;
  }
}

async function ledgerSnapshotChanged(tx: any, payout: { id: string; period: string; basis: "invoice" | "collected"; adjustmentOfId: string | null }) {
  const db = tx;
  const { rows } = await commissionRowsForMonth(db, payout.period, payout.basis);
  const fields = {
    invoiceId: commissionEntries.invoiceId,
    beneficiaryName: commissionEntries.beneficiaryName,
    role: commissionEntries.role,
    baseCents: commissionEntries.baseCents,
    commissionCents: commissionEntries.commissionCents,
    reversalCents: commissionEntries.reversalCents,
    netCommissionCents: commissionEntries.netCommissionCents,
  };
  const key = (row: { invoiceId: string; beneficiaryName: string; role: string }) =>
    `${row.invoiceId}|${row.beneficiaryName.trim()}|${row.role}`;
  if (payout.adjustmentOfId) {
    const parentEntries = await db.select(fields).from(commissionEntries).where(eq(commissionEntries.payoutId, payout.adjustmentOfId));
    const priorPaid = await db
      .select({ id: commissionPayouts.id })
      .from(commissionPayouts)
      .where(and(
        eq(commissionPayouts.adjustmentOfId, payout.adjustmentOfId),
        eq(commissionPayouts.status, "paid"),
        sql`${commissionPayouts.id} <> ${payout.id}`,
      ));
    const priorEntries = priorPaid.length
      ? await db.select(fields).from(commissionEntries).where(inArray(commissionEntries.payoutId, priorPaid.map((item: { id: string }) => item.id)))
      : [];
    const ownEntries = await db.select(fields).from(commissionEntries).where(eq(commissionEntries.payoutId, payout.id));
    const expected = mergeAdjustmentBaseline(
      parentEntries as never,
      [...priorEntries, ...ownEntries] as never,
    ).filter((row) => row.commissionCents !== 0 || row.reversalCents !== 0 || row.netCommissionCents !== 0);
    const current = new Map(rows.map((row) => [key(row), row]));
    if (expected.length !== rows.length) return true;
    for (const entry of expected) {
      const row = current.get(key(entry));
      if (!row) return true;
      if (row.baseCents !== entry.baseCents || row.commissionCents !== entry.commissionCents || row.reversalCents !== entry.reversalCents || row.netCommissionCents !== entry.netCommissionCents) return true;
    }
    return false;
  }
  const entries = await db.select(fields).from(commissionEntries).where(eq(commissionEntries.payoutId, payout.id));
  if (rows.length !== entries.length) return true;
  const current = new Map(rows.map((row) => [key(row), row]));
  for (const entry of entries) {
    const row = current.get(key(entry));
    if (!row) return true;
    if (
      row.baseCents !== entry.baseCents ||
      row.commissionCents !== entry.commissionCents ||
      row.reversalCents !== entry.reversalCents ||
      row.netCommissionCents !== entry.netCommissionCents
    ) return true;
  }
  return false;
}

async function refundsChangedSince(db: any, payoutId: string, createdAt: Date) {
  const [refund] = await db
    .select({ id: cancellationCases.id })
    .from(cancellationCases)
    .innerJoin(commissionEntries, eq(commissionEntries.invoiceId, cancellationCases.invoiceId))
    .where(and(
      eq(commissionEntries.payoutId, payoutId),
      sql`${cancellationCases.updatedAt} > ${createdAt.toISOString()}::timestamptz`,
    ))
    .limit(1);
  if (refund) return true;
  const [invoiceChange] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .innerJoin(commissionEntries, eq(commissionEntries.invoiceId, invoices.id))
    .where(and(
      eq(commissionEntries.payoutId, payoutId),
      sql`${invoices.updatedAt} > ${createdAt.toISOString()}::timestamptz`,
    ))
    .limit(1);
  if (invoiceChange) return true;
  const [paymentChange] = await db
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(commissionEntries, eq(commissionEntries.invoiceId, payments.invoiceId))
    .where(and(
      eq(commissionEntries.payoutId, payoutId),
      inArray(payments.status, ["valid", "pending"]),
      sql`${payments.createdAt} > ${createdAt.toISOString()}::timestamptz`,
    ))
    .limit(1);
  return Boolean(paymentChange);
}

export const commissionPayoutsRoute = new Hono<AppEnv>();

commissionPayoutsRoute.get(
  "/",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const rows = await getDb()
      .select({
        id: commissionPayouts.id,
        period: commissionPayouts.period,
        basis: commissionPayouts.basis,
        status: commissionPayouts.status,
        totalCommissionCents: commissionPayouts.totalCommissionCents,
        totalReversalCents: commissionPayouts.totalReversalCents,
        totalNetCents: commissionPayouts.totalNetCents,
        adjustmentOfId: commissionPayouts.adjustmentOfId,
        createdAt: commissionPayouts.createdAt,
        approvedAt: commissionPayouts.approvedAt,
        paidAt: commissionPayouts.paidAt,
        entryCount: sql<number>`count(${commissionEntries.id})::int`,
      })
      .from(commissionPayouts)
      .leftJoin(commissionEntries, eq(commissionEntries.payoutId, commissionPayouts.id))
      .groupBy(commissionPayouts.id)
      .orderBy(desc(commissionPayouts.createdAt));
    return c.json(rows);
  },
);

commissionPayoutsRoute.get(
  "/:id",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const detail = await payoutDetail(c.req.param("id"));
    if (!detail) return c.json(error("NOT_FOUND", "找不到佣金批次。"), 404);
    return c.json(detail);
  },
);

commissionPayoutsRoute.post(
  "/",
  requireAuth,
  requireCapability("commission.payout"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(error("VALIDATION_ERROR", "批次月份或基準不正確。"), 400);
    const db = getDb();
    try {
      const result = await db.transaction(async (tx) => {
        await setSerializable(tx);
        const [existing] = await tx
          .select({ id: commissionPayouts.id })
          .from(commissionPayouts)
          .where(and(
            eq(commissionPayouts.period, parsed.data.period),
            eq(commissionPayouts.basis, parsed.data.basis),
            isNull(commissionPayouts.adjustmentOfId),
            inArray(commissionPayouts.status, ["draft", "approved", "paid"]),
          ))
          .limit(1);
        if (existing) throw new Error("PAYOUT_EXISTS");
        const { rows, dataQualityWarning, unallocatedReversalCents, unallocatedInvoiceIds } = await commissionRowsForMonth(tx as never, parsed.data.period, parsed.data.basis);
        if (unallocatedReversalCents > 0) throw new UnallocatedReversalError(unallocatedReversalCents, unallocatedInvoiceIds);
        if (rows.length === 0) throw new Error("NO_COMMISSION");
        const totals = rows.reduce((summary, row) => ({
          commission: summary.commission + row.commissionCents,
          reversal: summary.reversal + row.reversalCents,
          net: summary.net + row.netCommissionCents,
        }), { commission: 0, reversal: 0, net: 0 });
        if (totals.net < 0) throw new Error("NEGATIVE_COMMISSION");
        const [created] = await tx
          .insert(commissionPayouts)
          .values({
            period: parsed.data.period,
            basis: parsed.data.basis,
            totalCommissionCents: totals.commission,
            totalReversalCents: totals.reversal,
            totalNetCents: totals.net,
            createdBy: c.get("user").id,
          })
          .returning();
        await tx.insert(commissionEntries).values(rows.map((row) => ({
          payoutId: created.id,
          invoiceId: row.invoiceId,
          beneficiaryName: row.beneficiaryName,
          role: row.role,
          rate: String(row.rate),
          baseCents: row.baseCents,
          commissionCents: row.commissionCents,
          reversalCents: row.reversalCents,
          netCommissionCents: row.netCommissionCents,
          status: "accrued" as const,
        })));
        await tx.insert(auditLogs).values({
          actorId: c.get("user").id,
          action: "commission_payout_created",
          entityType: "commission_payout",
          entityId: created.id,
          after: { period: parsed.data.period, basis: parsed.data.basis, ...totals, entryCount: rows.length },
          requestId: c.get("requestId"),
        });
        return { created, dataQualityWarning };
      });
      const detail = await payoutDetail(result.created.id);
      return c.json({
        ...detail,
        ...(result.dataQualityWarning ? { dataQualityWarning: "部分 reversal 格式不完整，已跳過。" } : {}),
      }, 201);
    } catch (caught) {
      if (caught instanceof Error && caught.message === "PAYOUT_EXISTS") {
        return c.json(error("PAYOUT_EXISTS", "此月份及基準已有佣金批次。"), 409);
      }
      if (caught instanceof Error && caught.message === "NO_COMMISSION") {
        return c.json(error("NO_COMMISSION", "此月份沒有可計算佣金。"), 422);
      }
      if (caught instanceof UnallocatedReversalError) {
        return c.json(error("UNALLOCATED_REVERSAL", `${caught.message} 受影響 Invoice：${caught.invoiceIds.join(", ")}`), 422);
      }
      if (caught instanceof Error && caught.message === "NEGATIVE_COMMISSION") {
        return c.json(error("NEGATIVE_COMMISSION", "佣金淨額為負數，請先處理退款或建立調整。"), 422);
      }
      if (dbCode(caught) === "23505") {
        return c.json(error("PAYOUT_EXISTS", "此月份及基準已有佣金批次。"), 409);
      }
      if (dbCode(caught) === "40001") {
        return c.json(error("PAYOUT_CONFLICT", "佣金資料同時被更新，請重試。"), 409);
      }
      throw caught;
    }
  },
);

commissionPayoutsRoute.post(
  "/:id/adjust",
  requireAuth,
  requireCapability("commission.payout"),
  async (c) => {
    const parentId = c.req.param("id");
    try {
      const result = await getDb().transaction(async (tx) => {
        await setSerializable(tx);
        const [parent] = await tx.select().from(commissionPayouts).where(eq(commissionPayouts.id, parentId)).for("update");
        if (!parent) throw new Error("NOT_FOUND");
        if (parent.status !== "paid") throw new Error("PARENT_NOT_PAID");
        if (parent.adjustmentOfId) throw new Error("ADJUSTMENT_OF_ADJUSTMENT");
        const [existingAdjustment] = await tx.select({ id: commissionPayouts.id }).from(commissionPayouts).where(and(
          eq(commissionPayouts.adjustmentOfId, parent.id),
          inArray(commissionPayouts.status, ["draft", "approved"]),
        )).limit(1);
        if (existingAdjustment) throw new Error("ADJUSTMENT_EXISTS");
        const { rows, dataQualityWarning, unallocatedReversalCents, unallocatedInvoiceIds } = await commissionRowsForMonth(tx as never, parent.period, parent.basis);
        if (unallocatedReversalCents > 0) throw new UnallocatedReversalError(unallocatedReversalCents, unallocatedInvoiceIds);
        const parentEntries = await tx.select().from(commissionEntries).where(eq(commissionEntries.payoutId, parent.id));
        const priorAdjustments = await tx
          .select({ id: commissionPayouts.id })
          .from(commissionPayouts)
          .where(and(
            eq(commissionPayouts.adjustmentOfId, parent.id),
            eq(commissionPayouts.status, "paid"),
          ));
        const priorEntries = priorAdjustments.length
          ? await tx.select().from(commissionEntries).where(inArray(commissionEntries.payoutId, priorAdjustments.map((item) => item.id)))
          : [];
        const baseline = mergeAdjustmentBaseline(parentEntries, priorEntries);
        const deltas = buildCommissionAdjustmentRows(baseline, rows);
        if (deltas.length === 0) throw new Error("NO_ADJUSTMENT");
        const totals = deltas.reduce((summary, row) => ({
          commission: summary.commission + row.commissionCents,
          reversal: summary.reversal + row.reversalCents,
          net: summary.net + row.netCommissionCents,
        }), { commission: 0, reversal: 0, net: 0 });
        const [created] = await tx.insert(commissionPayouts).values({
          period: parent.period,
          basis: parent.basis,
          adjustmentOfId: parent.id,
          totalCommissionCents: totals.commission,
          totalReversalCents: totals.reversal,
          totalNetCents: totals.net,
          createdBy: c.get("user").id,
        }).returning();
        await tx.insert(commissionEntries).values(deltas.map((row) => ({
          payoutId: created.id,
          invoiceId: row.invoiceId,
          beneficiaryName: row.beneficiaryName,
          role: row.role,
          rate: String(row.rate),
          baseCents: row.baseCents,
          commissionCents: row.commissionCents,
          reversalCents: row.reversalCents,
          netCommissionCents: row.netCommissionCents,
          status: "accrued" as const,
        })));
        await tx.insert(auditLogs).values({
          actorId: c.get("user").id,
          action: "commission_payout_adjustment_created",
          entityType: "commission_payout",
          entityId: created.id,
          after: { parentPayoutId: parent.id, ...totals, entryCount: deltas.length },
          requestId: c.get("requestId"),
        });
        return { created, dataQualityWarning };
      });
      return c.json({
        ...(await payoutDetail(result.created.id)),
        ...(result.dataQualityWarning ? { dataQualityWarning: "部分 reversal 格式不完整，調整可能不完整。" } : {}),
      }, 201);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      if (message === "NOT_FOUND") return c.json(error("NOT_FOUND", "找不到佣金批次。"), 404);
      if (message === "PARENT_NOT_PAID") return c.json(error("PARENT_NOT_PAID", "只有已付款批次可以建立調整。"), 409);
      if (message === "ADJUSTMENT_OF_ADJUSTMENT") return c.json(error("INVALID_ADJUSTMENT", "調整批次不可再建立調整。"), 409);
      if (message === "ADJUSTMENT_EXISTS") return c.json(error("ADJUSTMENT_EXISTS", "此批次已有調整批次。"), 409);
      if (message === "NO_ADJUSTMENT") return c.json(error("NO_ADJUSTMENT", "此批次沒有需要調整的佣金。"), 422);
      if (caught instanceof UnallocatedReversalError) return c.json(error("UNALLOCATED_REVERSAL", `${caught.message} 受影響 Invoice：${caught.invoiceIds.join(", ")}`), 422);
      if (dbCode(caught) === "40001") return c.json(error("PAYOUT_CONFLICT", "佣金資料同時被更新，請重試。"), 409);
      throw caught;
    }
  },
);

commissionPayoutsRoute.post(
  "/:id/approve",
  requireAuth,
  requireCapability("commission.payout"),
  async (c) => {
    const id = c.req.param("id");
    const outcome = await runSerializableOutcome(async (tx) => {
      const [payout] = await tx.select().from(commissionPayouts).where(eq(commissionPayouts.id, id)).for("update");
      if (!payout) return { status: 404, body: error("NOT_FOUND", "找不到佣金批次。") };
      if (payout.status !== "draft") return { status: 409, body: error("INVALID_STATUS", "只有 draft 批次可以批核。") };
      if ((!payout.adjustmentOfId && await refundsChangedSince(tx, id, payout.createdAt)) || await ledgerSnapshotChanged(tx, payout)) {
        return { status: 409, body: error("PAYOUT_STALE", "批次建立後有退款、Invoice 或付款更新，請重新建立批次。") };
      }
      if (!payout.adjustmentOfId) {
        const { unallocatedReversalCents } = await commissionRowsForMonth(tx as never, payout.period, payout.basis);
        if (unallocatedReversalCents > 0) {
          return { status: 409, body: error("UNALLOCATED_REVERSAL", "有佣金 reversal 未能分配，請先處理。") };
        }
      }
      const [updated] = await tx.update(commissionPayouts).set({
        status: "approved",
        approvedBy: c.get("user").id,
        approvedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(commissionPayouts.id, id)).returning();
      await tx.update(commissionEntries).set({ status: "payable", updatedAt: new Date() }).where(eq(commissionEntries.payoutId, id));
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "commission_payout_approved",
        entityType: "commission_payout",
        entityId: id,
        before: { status: payout.status },
        after: { status: updated.status },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

commissionPayoutsRoute.post(
  "/:id/paid",
  requireAuth,
  requireCapability("commission.payout"),
  async (c) => {
    const id = c.req.param("id");
    const outcome = await runSerializableOutcome(async (tx) => {
      const [payout] = await tx.select().from(commissionPayouts).where(eq(commissionPayouts.id, id)).for("update");
      if (!payout) return { status: 404, body: error("NOT_FOUND", "找不到佣金批次。") };
      if (payout.status !== "approved") return { status: 409, body: error("INVALID_STATUS", "只有已批核批次可以標記已付款。") };
      if ((!payout.adjustmentOfId && await refundsChangedSince(tx, id, payout.createdAt)) || await ledgerSnapshotChanged(tx, payout)) {
        return { status: 409, body: error("PAYOUT_STALE", "批次建立後有退款、Invoice 或付款更新，請重新建立批次。") };
      }
      if (!payout.adjustmentOfId) {
        const { unallocatedReversalCents } = await commissionRowsForMonth(tx as never, payout.period, payout.basis);
        if (unallocatedReversalCents > 0) {
          return { status: 409, body: error("UNALLOCATED_REVERSAL", "有佣金 reversal 未能分配，請先處理。") };
        }
      }
      const [updated] = await tx.update(commissionPayouts).set({
        status: "paid",
        paidAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(commissionPayouts.id, id)).returning();
      await tx.update(commissionEntries).set({ status: "paid", updatedAt: new Date() }).where(eq(commissionEntries.payoutId, id));
      if (payout.totalNetCents !== 0) {
        await tx.insert(expenses).values({
          category: "commission",
          amountCents: payout.totalNetCents,
          paidAt: hktDate(new Date()),
          method: "transfer",
          reference: `佣金批次 ${payout.period} / ${payout.basis}`,
          commissionPayoutId: id,
          createdBy: c.get("user").id,
        }).onConflictDoNothing();
      }
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "commission_payout_paid",
        entityType: "commission_payout",
        entityId: id,
        before: { status: payout.status },
        after: { status: updated.status },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

commissionPayoutsRoute.post(
  "/:id/cancel",
  requireAuth,
  requireCapability("commission.payout"),
  async (c) => {
    const id = c.req.param("id");
    const outcome = await getDb().transaction(async (tx) => {
      const [payout] = await tx.select().from(commissionPayouts).where(eq(commissionPayouts.id, id)).for("update");
      if (!payout) return { status: 404, body: error("NOT_FOUND", "找不到佣金批次。") };
      if (!["draft", "approved"].includes(payout.status)) {
        return { status: 409, body: error("INVALID_STATUS", "只有 draft / approved 批次可以取消。") };
      }
      const [updated] = await tx.update(commissionPayouts).set({ status: "cancelled", updatedAt: new Date() }).where(eq(commissionPayouts.id, id)).returning();
      await tx.update(commissionEntries).set({ status: "reversed", updatedAt: new Date() }).where(eq(commissionEntries.payoutId, id));
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "commission_payout_cancelled",
        entityType: "commission_payout",
        entityId: id,
        before: { status: payout.status },
        after: { status: updated.status },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: updated };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

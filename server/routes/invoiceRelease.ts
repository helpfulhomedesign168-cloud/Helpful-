import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  invoiceVersions,
  invoices,
  notifications,
  numberSequences,
  users,
  workOrders,
} from "../db/schema";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { ensureMunicipalOrder } from "../municipalOrder";
import { workOrderNumberFromInvoice } from "../workOrderNumber";

const releaseSchema = z.object({
  department: z.enum(["engineering", "group_buy"]),
});

async function allocateNumber(tx: any, key: string, period: string, pad: number) {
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

const error = (code: string, message: string) => ({ error: { code, message } });

export const invoiceReleaseRoute = new Hono<AppEnv>();

/**
 * Explicit company decision to release an invoice to engineering or group-buy.
 * This is intentionally independent from payment amount / payment validation.
 */
invoiceReleaseRoute.post(
  "/:id/release",
  requireAuth,
  requireCapability("invoice.release"),
  async (c) => {
    const parsed = releaseSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(error("VALIDATION_ERROR", "請選擇工程部或團購部。"), 400);
    }
    const invoiceId = c.req.param("id");
    const actor = c.get("user");
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (["voided", "refunded", "partially_refunded", "completed"].includes(invoice.status)) {
        return { status: 409, body: error("INVOICE_CLOSED", "此發票已關閉，不可出工程單。") };
      }
      const [existing] = await tx
        .select({ id: workOrders.id, number: workOrders.number, status: workOrders.status, csOwnerId: workOrders.csOwnerId })
        .from(workOrders)
        .where(eq(workOrders.invoiceId, invoiceId))
        .limit(1);
      if (existing) {
        // Idempotent retry: a previous Step 4 submission may have released the
        // invoice before a later optional payment call failed.
        return { status: 200, body: { workOrder: existing, alreadyReleased: true } };
      }
      const [version] = await tx
        .select({ id: invoiceVersions.id })
        .from(invoiceVersions)
        .where(and(
          eq(invoiceVersions.invoiceId, invoiceId),
          eq(invoiceVersions.versionNo, invoice.currentVersion),
        ))
        .limit(1);
      if (!version) return { status: 409, body: error("INVOICE_VERSION_NOT_FOUND", "找不到發票版本。") };

      const department = parsed.data.department;
      let groupBuyCs: { id: string } | undefined;
      if (department === "group_buy") {
        [groupBuyCs] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, "group_buy_cs"), eq(users.active, true)))
          .limit(1);
        if (!groupBuyCs) {
          return { status: 422, body: error("GROUP_BUY_CS_NOT_FOUND", "沒有可用的團購CS。") };
        }
      }

      const now = new Date();
      const workOrderNumber = workOrderNumberFromInvoice(invoice.number)
        ?? `W${String(now.getFullYear()).slice(2)}${await allocateNumber(tx, "work_order_release", String(now.getFullYear()).slice(2), 5)}`;
      const [created] = await tx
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
      await ensureMunicipalOrder(tx, invoice, created.id);

      const supervisors = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, "cs_supervisor"), eq(users.active, true)));
      if (supervisors.length) {
        await tx.insert(notifications).values(supervisors.map((supervisor: { id: string }) => ({
          userId: supervisor.id,
          title: department === "group_buy" ? "新團購工程單已安排" : "新工程單待分配",
          body: department === "group_buy"
            ? `發票 ${invoice.number} 已由公司命脈安排出團購工程單 ${created.number}，已安排給團購CS。`
            : `發票 ${invoice.number} 已由公司命脈安排出工程單 ${created.number}，請分配。`,
          entityType: "work_order",
          entityId: created.id,
        })));
      }
      if (groupBuyCs) {
        await tx.insert(notifications).values({
          userId: groupBuyCs.id,
          title: "新團購工程單",
          body: `發票 ${invoice.number} 已由公司命脈安排團購工程單 ${created.number} 給你。`,
          entityType: "work_order",
          entityId: created.id,
        });
      }

      const nextStatus = Number(invoice.validPaidCents) >= invoice.totalCents ? "paid" : "released";
      await tx.update(invoices).set({ status: nextStatus, updatedAt: new Date() }).where(eq(invoices.id, invoiceId));
      await tx.insert(auditLogs).values({
        actorId: actor.id,
        action: "invoice_released",
        entityType: "invoice",
        entityId: invoiceId,
        after: { workOrderId: created.id, workOrderNumber: created.number, department, status: nextStatus },
        requestId: c.get("requestId"),
      });
      return { status: 201, body: { workOrder: created, alreadyReleased: false } };
    });
    return c.json(outcome.body as never, outcome.status as never);
  },
);

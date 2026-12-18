import { Hono } from "hono";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  auditLogs,
  cancellationCases,
  commissionEntries,
  customWorkRequests,
  customers,
  files,
  invoiceLines,
  invoiceNumberReservations,
  invoicePaymentPlan,
  invoiceVersions,
  invoices,
  payments,
  receipts,
  services,
  serviceCategories,
  users,
  workOrderAssignments,
  workOrders,
} from "../db/schema";
import { LinePriceError, normalizeLineAmounts } from "../invoiceAmounts";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import { hasCapability } from "../permissions";
import { netCollectedCents, outstandingForStatus, refundStatus } from "../accounting";
import { allocateInvoiceNumber, invoiceNumberPrefix, InvoiceNumberingError, reserveInvoiceNumber } from "../invoiceNumber";
import { ensureMunicipalOrder } from "../municipalOrder";
import type { Role } from "../roles";
import { deletePaymentProof, signedPaymentProof } from "../storage";

const categorySchema = z.enum(["self-pay", "grant-80k", "group-buy"]);

function canonicalJson(value: unknown) {
  return JSON.stringify(value);
}

export class PaymentPlanError extends Error {
  constructor(public code: "PLAN_AMOUNT_INVALID" | "PLAN_MODE_MIXED" | "PLAN_PERCENTAGE_INVALID" | "PLAN_BELOW_COMMITTED") {
    super(code);
  }
}

const lineSchema = z.object({
  serviceId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200),
  position: z.string().trim().max(120).optional(),
  quantity: z.number().positive().max(100000),
  measure: z.enum(["area", "length", "quantity", "fixed"]).optional(),
  length: z.number().nonnegative().optional(),
  width: z.number().nonnegative().optional(),
  dimensionUnit: z.enum(["呎", "寸"]).optional(),
  unit: z.string().trim().min(1).max(40),
  unitPriceCents: z.number().int().min(-1000000000),
  amountCents: z.number().int().optional(),
  amountOverrideReason: z.string().trim().max(300).optional(),
  manualAmountCents: z.number().int().nonnegative().optional(),
  manualAmountReason: z.string().trim().min(2).max(300).optional(),
  productStyleText: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
  showReasonOnInvoice: z.boolean().optional(),
  autoCreateService: z.boolean().optional(),
  commissionExcludedForSales: z.boolean().optional(),
  variationKind: z.enum(["deduction"]).optional(),
});

const paymentPlanRowSchema = z.object({
  label: z.string().trim().min(1).max(60),
  percentage: z.number().int().positive().max(100).optional(),
  amountCents: z.number().int().positive().optional(),
}).refine((row) => row.percentage !== undefined || row.amountCents !== undefined, {
  message: "每期需要百分比或金額。",
});

const createSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  salesName: z.string().trim().max(120).optional(),
  supervisorName: z.string().trim().max(120).optional(),
  discountRate: z.number().min(0).max(1).optional(),
  discountCents: z.number().int().nonnegative().optional(),
  notes: z.string().trim().max(1000).optional(),
  handwrittenNumber: z.string().trim().max(120).optional(),
  handwrittenTotalCents: z.number().int().positive().optional(),
  paymentPlan: z.array(paymentPlanRowSchema).min(1).max(10).optional(),
  team: z.enum(["A", "B", "C"]).nullable().optional(),
  isAdditional: z.boolean().optional().default(false),
  saleCommissionEligible: z.boolean().optional().default(true),
  parentInvoiceId: z.string().uuid().nullable().optional(),
  categories: z.array(categorySchema).min(1),
  grant: z
    .object({
      applicationNumber: z.string().trim().max(120).optional(),
      approvedAmountCents: z.number().int().nonnegative().optional(),
    })
    .optional(),
  customer: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(5).max(30),
    whatsapp: z.string().trim().max(30).optional(),
    contactName: z.string().trim().max(120).optional(),
    contactPhone: z.string().trim().max(30).optional(),
    address: z.string().trim().max(300).optional(),
    district: z.string().trim().max(80).optional(),
  }),
  invoiceNumberReservationId: z.string().uuid().optional(),
  lines: z.array(lineSchema).min(1).max(300),
});

const amendSchema = createSchema.extend({
  reason: z.string().trim().min(3).max(500),
  expectedVersion: z.number().int().positive(),
});

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

const error = (code: string, message: string) => ({
  error: { code, message },
});

class VersionConflictError extends Error {}

class InvoiceLockedError extends Error {}

function adjustCommittedPlan(plan: any[], totalCents: number, occupied: Map<number, number>) {
  const amounts = plan.map((row) => row.amountCents);
  let difference = totalCents - amounts.reduce((sum, value) => sum + value, 0);
  if (difference > 0) {
    amounts[amounts.length - 1] += difference;
    difference = 0;
  } else if (difference < 0) {
    for (let index = amounts.length - 1; index >= 0 && difference < 0; index -= 1) {
      const available = Math.max(0, amounts[index] - (occupied.get(plan[index].installment) ?? 0));
      const reduction = Math.min(available, -difference);
      amounts[index] -= reduction;
      difference += reduction;
    }
  }
  if (difference !== 0) throw new PaymentPlanError("PLAN_BELOW_COMMITTED");
  let used = 0;
  let percentageUsed = 0;
  return plan.map((row, index) => {
    const amountCents = amounts[index];
    used += amountCents;
    const percentage = index === plan.length - 1
      ? 100 - percentageUsed
      : (totalCents > 0 ? Math.round((amountCents / totalCents) * 100) : 0);
    percentageUsed += percentage;
    return { ...row, percentage, amountCents, cumulativeCents: used };
  });
}

const planErrorResponse = (caught: unknown) => {
  if (!(caught instanceof PaymentPlanError)) return null;
  return { code: caught.code, message: "付款計劃不正確。" };
};

type Category = "self-pay" | "grant-80k" | "group-buy";
const PLAN_DEFINITIONS: Record<Category, Array<{ label: string; percentage: number }>> = {
  "group-buy": [
    { label: "第一期訂金", percentage: 50 },
    { label: "尾數", percentage: 50 },
  ],
  "grant-80k": [
    { label: "第一期訂金", percentage: 30 },
    { label: "第二期訂金", percentage: 20 },
    { label: "尾數", percentage: 50 },
  ],
  "self-pay": [
    { label: "第一期訂金", percentage: 30 },
    { label: "第二期訂金", percentage: 20 },
    { label: "工程中期款", percentage: 30 },
    { label: "尾數", percentage: 20 },
  ],
};

export function primaryInvoiceCategory(categories: string[]): Category {
  if (categories.includes("grant-80k")) return "grant-80k";
  if (categories.includes("group-buy")) return "group-buy";
  return "self-pay";
}

export function buildPaymentPlan(categories: string[], totalCents: number) {
  const category = primaryInvoiceCategory(categories);
  const rows = PLAN_DEFINITIONS[category];
  let used = 0;
  return rows.map((row, index) => {
    const amountCents =
      index === rows.length - 1
        ? totalCents - used
        : Math.round((totalCents * row.percentage) / 100);
    used += amountCents;
    return {
      installment: index + 1,
      label: row.label,
      percentage: row.percentage,
      amountCents,
      cumulativeCents: used,
    };
  });
}

export function resolvePaymentPlan(
  categories: string[],
  totalCents: number,
  custom?: Array<{ label: string; percentage?: number; amountCents?: number }>,
) {
  if (!custom?.length) return buildPaymentPlan(categories, totalCents);
  const useAmounts = custom.every((row) => row.amountCents !== undefined);
  if (useAmounts) {
    const total = custom.reduce((sum, row) => sum + (row.amountCents ?? 0), 0);
    if (total !== totalCents) throw new PaymentPlanError("PLAN_AMOUNT_INVALID");
    let used = 0;
    let percentageUsed = 0;
    return custom.map((row, index) => {
      const amountCents = row.amountCents ?? 0;
      used += amountCents;
      const percentage = index === custom.length - 1
        ? 100 - percentageUsed
        : (totalCents > 0 ? Math.round((amountCents / totalCents) * 100) : 0);
      percentageUsed += percentage;
      return {
        installment: index + 1,
        label: row.label,
        percentage,
        amountCents,
        cumulativeCents: used,
      };
    });
  }
  if (!custom.every((row) => row.percentage !== undefined)) {
    throw new PaymentPlanError("PLAN_MODE_MIXED");
  }
  const totalPercentage = custom.reduce((sum, row) => sum + (row.percentage ?? 0), 0);
  if (Math.abs(totalPercentage - 100) > 0.001) {
    throw new PaymentPlanError("PLAN_PERCENTAGE_INVALID");
  }
  const exact = custom.map((row) => (totalCents * (row.percentage ?? 0)) / 100);
  const amounts = exact.map((value) => Math.floor(value));
  let remainder = totalCents - amounts.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < order.length && remainder > 0; i += 1) {
    amounts[order[i].index] += 1;
    remainder -= 1;
  }
  let used = 0;
  return custom.map((row, index) => {
    const percentage = row.percentage ?? 0;
    const amountCents = Math.max(0, amounts[index] ?? 0);
    used += amountCents;
    return {
      installment: index + 1,
      label: row.label,
      percentage,
      amountCents,
      cumulativeCents: used,
    };
  });
}

async function ensureAutoServices(tx: any, lines: any[], actorId: string, invoiceId: string) {
  const ids = new Map<number, string>();
  const needsCategory = await tx
    .select({ name: serviceCategories.name })
    .from(serviceCategories)
    .where(eq(serviceCategories.name, "自訂"))
    .limit(1);
  if (!needsCategory[0]) {
    await tx.insert(serviceCategories).values({ name: "自訂", sortOrder: 1 }).onConflictDoNothing();
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.autoCreateService || line.serviceId) continue;
    const [existing] = await tx
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.category, "自訂"), eq(services.name, line.name), eq(services.unit, line.unit)))
      .limit(1);
    if (existing) {
      ids.set(index, existing.id);
      continue;
    }
    const quantity = Number(line.quantity) > 0 ? Number(line.quantity) : 1;
    const [maxSort] = await tx
      .select({ value: sql<number>`coalesce(max(${services.sortOrder}), 0)::int` })
      .from(services)
      .where(eq(services.category, "自訂"));
    const [created] = await tx
      .insert(services)
      .values({
        code: `CUS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        name: line.name,
        category: "自訂",
        unit: line.unit,
        priceCents: Math.round(line.amountCents / quantity),
        sortOrder: Number(maxSort?.value ?? 0) + 1,
        measure: "fixed",
        costMode: "ratio",
        published: true,
        metadata: {
          details: line.notes ?? "",
          notes: line.notes ?? "",
          scope: "",
          source: "invoice_free_line",
          minQty: 0,
          minAmount: 0,
          increment: 0,
          minScope: "line",
          execution: "contractor",
          costMode: "ratio",
          options: [],
          allowPending: false,
          needsProductStyle: false,
        },
      })
      .returning({ id: services.id });
    await tx.insert(auditLogs).values({
      actorId,
      action: "service_auto_created",
      entityType: "service",
      entityId: created.id,
      after: { name: line.name, category: "自訂", unit: line.unit, priceCents: line.amountCents, invoiceId },
    });
    ids.set(index, created.id);
  }
  return ids;
}

async function invoiceDetail(id: string) {
  const db = getDb();
  const parentInvoice = alias(invoices, "parent_invoice");
  const rows = await db
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      currentVersion: invoices.currentVersion,
      invoiceDate: invoices.invoiceDate,
      categories: invoices.categories,
      salesName: invoices.salesName,
      supervisorName: invoices.supervisorName,
      discountRate: invoices.discountRate,
      team: invoices.team,
      isAdditional: invoices.isAdditional,
      saleCommissionEligible: invoices.saleCommissionEligible,
      parentInvoiceId: invoices.parentInvoiceId,
      parentInvoiceNumber: parentInvoice.number,
      grantApplicationNumber: invoices.grantApplicationNumber,
      grantApprovedAmountCents: invoices.grantApprovedAmountCents,
      totalCents: invoices.totalCents,
      notes: invoices.notes,
      handwrittenNumber: invoices.handwrittenNumber,
      handwrittenTotalCents: invoices.handwrittenTotalCents,
      handwrittenProofFileId: invoices.handwrittenProofFileId,
      priceAdjustmentCents: invoices.priceAdjustmentCents,
      priceAdjustmentReason: invoices.priceAdjustmentReason,
      discountCents: sql<number>`case when ${invoices.priceAdjustmentReason} = '總價折扣' then greatest(0, -${invoices.priceAdjustmentCents}) else 0 end`,
      validPaidCents: invoices.validPaidCents,
      createdAt: invoices.createdAt,
      customer: {
        id: customers.id,
        name: customers.name,
        phone: customers.phone,
        whatsapp: customers.whatsapp,
        contactName: customers.contactName,
        contactPhone: customers.contactPhone,
        address: customers.address,
        district: customers.district,
      },
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .leftJoin(parentInvoice, eq(invoices.parentInvoiceId, parentInvoice.id))
    .where(eq(invoices.id, id))
    .limit(1);
  if (!rows[0]) return null;
  const versionRows = await db
    .select()
    .from(invoiceVersions)
    .where(
      and(
        eq(invoiceVersions.invoiceId, id),
        eq(invoiceVersions.versionNo, rows[0].currentVersion),
      ),
    )
    .limit(1);
  const version = versionRows[0];
  if (!version) return null;
  const lines = await db
    .select()
    .from(invoiceLines)
    .where(eq(invoiceLines.versionId, version.id))
    .orderBy(invoiceLines.sortOrder, invoiceLines.id);
  const plan = await db
    .select()
    .from(invoicePaymentPlan)
    .where(eq(invoicePaymentPlan.invoiceId, id))
    .orderBy(invoicePaymentPlan.installment);
  const invoicePayments = await db
    .select()
    .from(payments)
    .where(eq(payments.invoiceId, id))
    .orderBy(payments.createdAt, payments.installment);
  const invoiceReceipts = await db
    .select({ id: receipts.id, paymentId: receipts.paymentId })
    .from(receipts)
    .innerJoin(payments, eq(receipts.paymentId, payments.id))
    .where(eq(payments.invoiceId, id));
  const validPayments = invoicePayments.filter((payment) => payment.status === "valid");
  const pendingPayments = invoicePayments.filter((payment) => payment.status === "pending");
  function allocatePayments(source: typeof validPayments) {
    const amounts = new Map<number, number>();
    const ids = new Map<number, string[]>();
    for (const payment of source) {
      let remaining = payment.amountCents;
      for (const stage of plan) {
        if (remaining <= 0) break;
        const already = amounts.get(stage.installment) ?? 0;
        const allocated = Math.min(Math.max(0, stage.amountCents - already), remaining);
        if (allocated <= 0) continue;
        amounts.set(stage.installment, already + allocated);
        ids.set(stage.installment, [...(ids.get(stage.installment) ?? []), payment.id]);
        remaining -= allocated;
      }
    }
    return { amounts, ids };
  }
  const validAllocation = allocatePayments(validPayments);
  const pendingAllocation = allocatePayments(pendingPayments);
  const installments = plan.map((stage, index) => {
    const priorPaid = plan.slice(0, index).every((prior) =>
      (validAllocation.amounts.get(prior.installment) ?? 0) >= prior.amountCents,
    );
    const received = validAllocation.amounts.get(stage.installment) ?? 0;
    const pending = pendingAllocation.amounts.get(stage.installment) ?? 0;
    const paymentIds = validAllocation.ids.get(stage.installment) ?? [];
    const receiptIds = invoiceReceipts
      .filter((receipt) => paymentIds.includes(receipt.paymentId))
      .map((receipt) => receipt.id);
    const hasUnreceipted = paymentIds.some(
      (paymentId) => !invoiceReceipts.some((receipt) => receipt.paymentId === paymentId),
    );
    const status = !priorPaid
      ? "locked"
      : pending > 0
        ? "under_review"
        : hasUnreceipted
          ? "ready_receipt"
          : received >= stage.amountCents
            ? "receipted"
            : "awaiting_payment";
    return {
      ...stage,
      receivedCents: received,
      pendingCents: pending,
      status,
      paymentIds,
      receiptIds,
    };
  });
  const validPaidCents = validPayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  const pendingPaidCents = pendingPayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  let handwrittenProofUrl: string | null = null;
  if (rows[0].handwrittenProofFileId) {
    const [proof] = await db.select({ storageKey: files.storageKey }).from(files).where(eq(files.id, rows[0].handwrittenProofFileId)).limit(1);
    if (proof) handwrittenProofUrl = await signedPaymentProof(proof.storageKey).catch(() => null);
  }
  const [refunded] = await db
    .select({ total: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::bigint` })
    .from(cancellationCases)
    .where(and(eq(cancellationCases.invoiceId, id), eq(cancellationCases.status, "completed")));
  const refundedCents = Number(refunded?.total ?? 0);
  const [workOrder] = await db
    .select({
      id: workOrders.id,
      number: workOrders.number,
      status: workOrders.status,
      csOwnerId: workOrders.csOwnerId,
      csOwnerRole: users.role,
    })
    .from(workOrders)
    .leftJoin(users, eq(users.id, workOrders.csOwnerId))
    .where(eq(workOrders.invoiceId, id))
    .limit(1);
  return {
    ...rows[0],
    workOrder: workOrder ?? null,
    handwrittenProofUrl,
    refundedCents,
    netPaidCents: netCollectedCents(validPaidCents, refundedCents),
    refundStatus: refundStatus(validPaidCents, refundedCents),
    outstandingCents: outstandingForStatus(rows[0].status, rows[0].totalCents, validPaidCents, refundedCents),
    version: {
      id: version.id,
      versionNo: version.versionNo,
      reason: version.reason,
      createdAt: version.createdAt,
    },
    lines: lines.map((line) => ({
      id: line.id,
      serviceId: line.serviceId,
      name: line.name,
      position: line.position,
      quantity: line.quantity,
      unit: line.unit,
      unitPriceCents: line.unitPriceCents,
      amountCents: line.amountCents,
      priceAdjustmentCents: Number((line.metadata as Record<string, unknown> | null)?.priceAdjustmentCents ?? 0),
      priceAdjustmentReason: (line.metadata as Record<string, unknown> | null)?.manualAmountReason ?? null,
      productStyleText: line.productStyleText,
      notes: (line.metadata as Record<string, unknown> | null)?.notes ?? null,
      measure: ((line.metadata as Record<string, unknown> | null)?.measure as string | null) ?? null,
      length: ((line.metadata as Record<string, unknown> | null)?.length as number | null) ?? null,
      width: ((line.metadata as Record<string, unknown> | null)?.width as number | null) ?? null,
      dimensionUnit: ((line.metadata as Record<string, unknown> | null)?.dimensionUnit as string | null) ?? null,
      showReasonOnInvoice: Boolean((line.metadata as Record<string, unknown> | null)?.showReasonOnInvoice),
      autoCreateService: Boolean((line.metadata as Record<string, unknown> | null)?.autoCreateService),
      commissionExcludedForSales: Boolean((line.metadata as Record<string, unknown> | null)?.commissionExcludedForSales),
      variationKind: ((line.metadata as Record<string, unknown> | null)?.variationKind as string | null) ?? null,
    })),
    paymentStatus: {
      validPaidCents,
      pendingPaidCents,
      percentPaid: rows[0].totalCents > 0 ? Number(((validPaidCents / rows[0].totalCents) * 100).toFixed(2)) : 0,
      completed: validPaidCents >= rows[0].totalCents,
      installments,
    },
  };
}

export function redactInvoiceForRole(detail: any, role: Role) {
  if (hasCapability(role, "payment.read")) return detail;
  return {
    ...detail,
    validPaidCents: 0,
    refundedCents: 0,
    netPaidCents: 0,
    refundStatus: "none",
    outstandingCents: 0,
    handwrittenTotalCents: null,
    handwrittenProofUrl: null,
    financialsRedacted: true,
    paymentStatus: undefined,
  };
}

export const invoicesRoute = new Hono<AppEnv>();

invoicesRoute.delete(
  "/:id",
  requireAuth,
  requireCapability("invoice.delete"),
  async (c) => {
    const id = c.req.param("id");
    let deletedStorageKeys: string[] = [];
    const outcome = await getDb().transaction(async (tx) => {
      const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).for("update");
      if (!invoice) return { status: 404, body: error("NOT_FOUND", "找不到發票。") };
      if (!["issued", "partially_paid"].includes(invoice.status)) {
        return { status: 409, body: error("INVOICE_NOT_DELETABLE", "只有未收款或收款中的發票可以刪除。") };
      }
      const [paymentCount] = await tx.select({ count: sql<number>`count(*)::int` }).from(payments).where(eq(payments.invoiceId, id));
      if (Number(paymentCount?.count ?? 0) > 0) {
        return { status: 409, body: error("INVOICE_HAS_PAYMENTS", "此發票已有付款紀錄，不可刪除。") };
      }
      const [order] = await tx.select({ id: workOrders.id }).from(workOrders).where(eq(workOrders.invoiceId, id)).limit(1);
      if (order) return { status: 409, body: error("INVOICE_HAS_ORDER", "此發票已有工程單，不可刪除。") };
      const [refund] = await tx.select({ id: cancellationCases.id }).from(cancellationCases).where(eq(cancellationCases.invoiceId, id)).limit(1);
      if (refund) return { status: 409, body: error("INVOICE_HAS_REFUND", "此發票已有退款個案，不可刪除。") };
      const [commission] = await tx.select({ id: commissionEntries.id }).from(commissionEntries).where(eq(commissionEntries.invoiceId, id)).limit(1);
      if (commission) return { status: 409, body: error("INVOICE_HAS_COMMISSION", "此發票已有佣金批次紀錄，不可刪除。") };
      const [custom] = await tx.select({ id: customWorkRequests.id }).from(customWorkRequests).where(eq(customWorkRequests.invoiceId, id)).limit(1);
      if (custom) return { status: 409, body: error("INVOICE_HAS_CUSTOM_WORK", "此發票有自訂工程申請，不可刪除。") };
      const deletedFiles = await tx
        .select({ id: files.id, storageKey: files.storageKey })
        .from(files)
        .where(and(eq(files.ownerId, id), inArray(files.ownerType, ["invoice", "invoice_handwriting"])));
      await tx.delete(files).where(and(eq(files.ownerId, id), inArray(files.ownerType, ["invoice", "invoice_handwriting"])));
      deletedStorageKeys = deletedFiles.map((file) => file.storageKey);
      await tx.delete(invoiceLines).where(inArray(invoiceLines.versionId, tx.select({ id: invoiceVersions.id }).from(invoiceVersions).where(eq(invoiceVersions.invoiceId, id))));
      await tx.delete(invoicePaymentPlan).where(eq(invoicePaymentPlan.invoiceId, id));
      await tx.delete(invoiceVersions).where(eq(invoiceVersions.invoiceId, id));
      await tx.delete(invoices).where(eq(invoices.id, id));
      await tx.insert(auditLogs).values({
        actorId: c.get("user").id,
        action: "invoice_deleted",
        entityType: "invoice",
        entityId: id,
        before: { number: invoice.number, totalCents: invoice.totalCents, status: invoice.status },
        requestId: c.get("requestId"),
      });
      return { status: 200, body: { ok: true } };
    });
    if (outcome.status === 200) {
      const failed: string[] = [];
      for (const key of deletedStorageKeys) {
        try {
          await deletePaymentProof(key);
        } catch {
          failed.push(key);
        }
      }
      if (failed.length) {
        await getDb().insert(auditLogs).values({
          actorId: c.get("user").id,
          action: "invoice_file_cleanup_failed",
          entityType: "invoice",
          entityId: id,
          after: { storageKeys: failed },
          requestId: c.get("requestId"),
        }).catch(() => {});
      }
    }
    return c.json(outcome.body as never, outcome.status as never);
  },
);

invoicesRoute.get(
  "/",
  requireAuth,
  requireCapability("invoice.read"),
  async (c) => {
    const db = getDb();
    const user = c.get("user");
    const parentInvoice = alias(invoices, "parent_invoice");
    const q = c.req.query("q")?.trim();
    const status = c.req.query("status");
    const limit = Math.min(Number(c.req.query("limit") ?? 50) || 50, 100);
    const conditions = [];
    if (status) conditions.push(eq(invoices.status, status as never));
    if (q) {
      conditions.push(
        or(
          ilike(invoices.number, `%${q}%`),
          ilike(customers.name, `%${q}%`),
          ilike(customers.phone, `%${q}%`),
        ),
      );
    }
    const rows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        invoiceDate: invoices.invoiceDate,
        categories: invoices.categories,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        pendingPaidCents: sql<number>`coalesce((select sum(p.amount_cents) from payments p where p.invoice_id = ${invoices.id} and p.status = 'pending'), 0)::int`,
        salesName: invoices.salesName,
        discountRate: invoices.discountRate,
        team: invoices.team,
        isAdditional: invoices.isAdditional,
        parentInvoiceId: invoices.parentInvoiceId,
        parentInvoiceNumber: parentInvoice.number,
        createdAt: invoices.createdAt,
        customerName: customers.name,
        customerPhone: customers.phone,
        customerAddress: customers.address,
        customerDistrict: customers.district,
        workOrderId: workOrders.id,
        workOrderCsOwnerRole: users.role,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(parentInvoice, eq(invoices.parentInvoiceId, parentInvoice.id))
      .leftJoin(workOrders, eq(workOrders.invoiceId, invoices.id))
      .leftJoin(users, eq(users.id, workOrders.csOwnerId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(invoices.createdAt))
      .limit(limit);
    if (!hasCapability(user.role, "payment.read") && !hasCapability(user.role, "payment.progress.read")) {
      return c.json(rows.map((row) => ({ ...row, validPaidCents: 0, pendingPaidCents: 0 })));
    }
    return c.json(rows);
  },
);

invoicesRoute.get(
  "/variations",
  requireAuth,
  requireCapability("invoice.read"),
  async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    const conditions = [
      eq(invoiceVersions.versionNo, invoices.currentVersion),
      or(
        sql`${invoiceLines.metadata}->>'variationKind' = 'deduction'`,
        sql`${invoiceLines.metadata}->>'commissionExcludedForSales' = 'true'`,
      ),
    ];
    if (q) {
      conditions.push(or(
        ilike(invoices.number, `%${q}%`),
        ilike(customers.name, `%${q}%`),
        ilike(customers.address, `%${q}%`),
        ilike(invoiceLines.name, `%${q}%`),
        ilike(workOrders.number, `%${q}%`),
      )!);
    }
    const rows = await getDb()
      .select({
        lineId: invoiceLines.id,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        invoiceDate: invoices.invoiceDate,
        invoiceStatus: invoices.status,
        invoiceTotalCents: invoices.totalCents,
        customerName: customers.name,
        customerAddress: customers.address,
        customerDistrict: customers.district,
        workOrderId: workOrders.id,
        workOrderNumber: workOrders.number,
        name: invoiceLines.name,
        notes: sql<string | null>`${invoiceLines.metadata}->>'notes'`,
        quantity: invoiceLines.quantity,
        unit: invoiceLines.unit,
        amountCents: invoiceLines.amountCents,
        variationKind: sql<string | null>`${invoiceLines.metadata}->>'variationKind'`,
        createdAt: invoiceVersions.createdAt,
      })
      .from(invoiceLines)
      .innerJoin(invoiceVersions, eq(invoiceLines.versionId, invoiceVersions.id))
      .innerJoin(invoices, eq(invoiceVersions.invoiceId, invoices.id))
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(workOrders, eq(workOrders.invoiceId, invoices.id))
      .where(and(...conditions))
      .orderBy(desc(invoiceVersions.createdAt), asc(invoiceLines.sortOrder))
      .limit(1000);
    return c.json(rows);
  },
);

invoicesRoute.get(
  "/:id",
  requireAuth,
  requireCapability("invoice.read"),
  async (c) => {
    const user = c.get("user");
    const id = c.req.param("id");
    const detail = await invoiceDetail(id);
    if (!detail) return c.json(error("NOT_FOUND", "找不到發票。"), 404);
    return c.json(redactInvoiceForRole(detail, user.role));
  },
);

invoicesRoute.post(
  "/:id/amendments",
  requireAuth,
  requireCapability("invoice.amend"),
  async (c) => {
    const parsed = amendSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "修改資料不完整或不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const input = parsed.data;
    const invoiceId = c.req.param("id");
    const db = getDb();
    const currentRows = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, invoiceId))
      .limit(1);
    const current = currentRows[0];
    if (!current) return c.json(error("NOT_FOUND", "找不到發票。"), 404);
    if (
      input.expectedVersion !== undefined &&
      input.expectedVersion !== current.currentVersion
    ) {
      return c.json(error("VERSION_CONFLICT", "此發票已被其他人更新，請重新載入。"), 409);
    }
    if (input.parentInvoiceId) {
      if (input.parentInvoiceId === invoiceId) {
        return c.json(error("INVALID_PARENT", "發票不可作為自己的原單。"), 422);
      }
      const [parent] = await db
        .select({ id: invoices.id })
        .from(invoices)
        .where(eq(invoices.id, input.parentInvoiceId))
        .limit(1);
      if (!parent) return c.json(error("INVALID_PARENT", "找不到原單。"), 422);
    }
    if (["voided", "refunded", "partially_refunded"].includes(current.status)) {
      return c.json(error("INVOICE_CLOSED", "此發票已關閉，不可修改。"), 409);
    }
    const currentCustomer = await db
      .select()
      .from(customers)
      .where(eq(customers.id, current.customerId))
      .limit(1);
    if (!currentCustomer[0]) {
      return c.json(error("NOT_FOUND", "找不到客戶。"), 404);
    }
    if (currentCustomer[0].phone !== input.customer.phone) {
      return c.json(
        error("CUSTOMER_CHANGE_BLOCKED", "修改單不可更改客戶電話。"),
        422,
      );
    }
    const actor = c.get("user");
    const csRestricted = ["cs", "group_buy_cs", "cs_supervisor"].includes(actor.role);
    let csOldLines: Array<{ id: string; name: string; quantity: string; unit: string; unitPriceCents: number; amountCents: number; metadata: Record<string, unknown> | null }> = [];
    if (csRestricted) {
      const [ownedOrder] = await db
        .select({ id: workOrders.id, csOwnerId: workOrders.csOwnerId })
        .from(workOrders)
        .where(eq(workOrders.invoiceId, invoiceId))
        .limit(1);
      if (!ownedOrder || ownedOrder.csOwnerId !== actor.id) {
        return c.json(error("FORBIDDEN", "你只可為自己跟進的工程單新增項目。"), 403);
      }
      const [currentVersion] = await db
        .select({ id: invoiceVersions.id })
        .from(invoiceVersions)
        .where(and(
          eq(invoiceVersions.invoiceId, invoiceId),
          eq(invoiceVersions.versionNo, current.currentVersion),
        ))
        .limit(1);
      if (!currentVersion) return c.json(error("NOT_FOUND", "找不到發票版本。"), 404);
      csOldLines = await db
        .select({
          id: invoiceLines.id,
          name: invoiceLines.name,
          quantity: invoiceLines.quantity,
          unit: invoiceLines.unit,
          unitPriceCents: invoiceLines.unitPriceCents,
          amountCents: invoiceLines.amountCents,
          metadata: invoiceLines.metadata,
        })
        .from(invoiceLines)
        .where(eq(invoiceLines.versionId, currentVersion.id))
        .orderBy(invoiceLines.sortOrder, invoiceLines.id);
      const same = (left: unknown, right: unknown) => (left ?? null) === (right ?? null);
      const currentDiscount = current.priceAdjustmentReason === "總價折扣"
        ? Math.max(0, -current.priceAdjustmentCents)
        : 0;
      const headerUnchanged =
        same(input.salesName, current.salesName) &&
        same(input.supervisorName, current.supervisorName) &&
        same(input.team ?? null, current.team) &&
        (input.isAdditional ?? false) === current.isAdditional &&
        same(input.parentInvoiceId ?? null, current.parentInvoiceId) &&
        canonicalJson(input.categories) === canonicalJson(current.categories) &&
        (input.discountCents ?? currentDiscount) === currentDiscount &&
        Number(input.discountRate ?? current.discountRate) === Number(current.discountRate) &&
        (input.notes === undefined || same(input.notes, current.notes)) &&
        same(input.customer.name, currentCustomer[0].name) &&
        same(input.customer.whatsapp ?? null, currentCustomer[0].whatsapp) &&
        same(input.customer.contactName ?? null, currentCustomer[0].contactName) &&
        same(input.customer.contactPhone ?? null, currentCustomer[0].contactPhone) &&
        (input.handwrittenNumber === undefined || same(input.handwrittenNumber || null, current.handwrittenNumber || null)) &&
        same(input.customer.address ?? null, currentCustomer[0].address) &&
        same(input.customer.district ?? null, currentCustomer[0].district) &&
        same(
          input.categories.includes("grant-80k") ? (input.grant?.applicationNumber ?? null) : null,
          input.categories.includes("grant-80k") ? (current.grantApplicationNumber ?? null) : null,
        ) &&
        same(
          input.categories.includes("grant-80k") ? (input.grant?.approvedAmountCents ?? null) : null,
          input.categories.includes("grant-80k") ? (current.grantApprovedAmountCents ?? null) : null,
        );
      if (!headerUnchanged) {
        return c.json(error("CS_AMEND_RESTRICTED", "工程部只可為自己的工程單追加項目，不可修改單據資料或價錢。"), 403);
      }
      if (input.lines.length < csOldLines.length) {
        return c.json(error("CS_AMEND_RESTRICTED", "工程部不可刪除現有工程項目。"), 403);
      }
      const oldShapeUnchanged = csOldLines.every((oldLine, index) => {
        const next = input.lines[index];
        if (!next) return false;
        const oldQuantity = Number(oldLine.quantity);
        const metadata = oldLine.metadata ?? {};
        const oldAmount = Number(oldLine.amountCents);
        const nextAmount = next.manualAmountCents ?? Math.round((Number(next.quantity) || 0) * next.unitPriceCents);
        return (
          oldLine.name === next.name &&
          oldQuantity === Number(next.quantity) &&
          oldLine.unit === next.unit &&
          oldLine.unitPriceCents === next.unitPriceCents &&
          oldAmount === nextAmount &&
          Boolean(metadata.commissionExcludedForSales) === Boolean(next.commissionExcludedForSales)
        );
      });
      if (!oldShapeUnchanged) {
        return c.json(error("CS_AMEND_RESTRICTED", "工程部只可追加新項目，不可修改現有項目。"), 403);
      }
    }
    const hasGrant = input.categories.includes("grant-80k");
    if (
      !hasGrant &&
      (input.grant?.applicationNumber || input.grant?.approvedAmountCents)
    ) {
      return c.json(
        error("INVALID_GRANT", "只有 8萬資助單可以填寫批核資料。"),
        422,
      );
    }
    let amounts;
    try {
      amounts = normalizeLineAmounts(input.lines, c.get("user").role);
    } catch (e) {
      if (e instanceof LinePriceError) {
        if (e.code === "PRICE_ADJUST_FORBIDDEN") return c.json(error("FORBIDDEN", "你沒有手動改價權限。"), 403);
        if (e.code === "PRICE_ADJUST_REASON_REQUIRED") return c.json(error("PRICE_ADJUST_REASON_REQUIRED", "手動改價必須填寫原因。"), 422);
        return c.json(error("INVALID_TOTAL", "項目金額必須大於 0。"), 422);
      }
      throw e;
    }
    if (csRestricted) {
      amounts = amounts.map((line, index) => {
        const previous = csOldLines[index];
        return {
          ...line,
          commissionExcludedForSales: previous
            ? Boolean((previous.metadata as Record<string, unknown> | null)?.commissionExcludedForSales)
            : line.variationKind === "deduction"
              ? Boolean(line.commissionExcludedForSales)
              : true,
        };
      });
    }
    const lineTotalCents = amounts.reduce((sum, line) => sum + line.amountCents, 0);
    const currentDiscountCents = current.priceAdjustmentReason === "總價折扣"
      ? Math.max(0, -current.priceAdjustmentCents)
      : 0;
    const discountCents = input.discountCents ?? currentDiscountCents;
    if (discountCents > lineTotalCents) {
      return c.json(error("INVALID_DISCOUNT", "總折扣不可大於工程總額。"), 422);
    }
    const totalCents = lineTotalCents - discountCents;
    if (totalCents <= 0) {
      return c.json(error("INVALID_TOTAL", "發票金額必須大於 0。"), 422);
    }
    const [committedPayments] = await db
      .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint` })
      .from(payments)
      .where(and(eq(payments.invoiceId, invoiceId), sql`${payments.status} in ('valid','pending')`));
    const committedCents = Number(committedPayments?.total ?? 0);
    if (totalCents < committedCents) {
      return c.json(error("TOTAL_BELOW_PAID", "修改後總額不可低於已收或待核對金額；如屬工程減項，請先辦理退款流程。"), 422);
    }
    let resolvedPlan;
    try {
      resolvedPlan = resolvePaymentPlan(input.categories, totalCents, input.paymentPlan);
    } catch (caught) {
      const planError = planErrorResponse(caught);
      if (planError) return c.json(error(planError.code, planError.message), 422);
      throw caught;
    }
    const actorId = c.get("user").id;
    const nextVersion = current.currentVersion + 1;
    try {
      await db.transaction(async (tx) => {
      const [lockedInvoice] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, invoiceId))
        .for("update");
      if (!lockedInvoice) throw new VersionConflictError();
      if (
        lockedInvoice.status === "voided" ||
        lockedInvoice.status === "refunded" ||
        lockedInvoice.status === "completed"
      ) {
        throw new InvoiceLockedError();
      }
      if (lockedInvoice.currentVersion !== input.expectedVersion) {
        throw new VersionConflictError();
      }
      const adjustment = { cents: -discountCents, reason: discountCents > 0 ? "總價折扣" : null };
      const [existingOrder] = await tx
        .select({ id: workOrders.id })
        .from(workOrders)
        .where(eq(workOrders.invoiceId, invoiceId))
        .limit(1);
      const [oldVersion] = await tx
        .select({ id: invoiceVersions.id })
        .from(invoiceVersions)
        .where(and(
          eq(invoiceVersions.invoiceId, invoiceId),
          eq(invoiceVersions.versionNo, current.currentVersion),
        ))
        .limit(1);
      const oldVersionLines = oldVersion
        ? await tx
            .select({ id: invoiceLines.id, sortOrder: invoiceLines.sortOrder, name: invoiceLines.name })
            .from(invoiceLines)
            .where(eq(invoiceLines.versionId, oldVersion.id))
            .orderBy(invoiceLines.sortOrder, invoiceLines.id)
        : [];
      let planToUse = resolvedPlan;
      if (committedCents > 0 || existingOrder) {
        const currentPlan = await tx
          .select()
          .from(invoicePaymentPlan)
          .where(eq(invoicePaymentPlan.invoiceId, invoiceId))
          .orderBy(invoicePaymentPlan.installment);
        const occupiedRows = await tx
          .select({
            installment: payments.installment,
            total: sql<number>`coalesce(sum(${payments.amountCents}), 0)::bigint`,
          })
          .from(payments)
          .where(and(eq(payments.invoiceId, invoiceId), sql`${payments.status} in ('valid','pending')`))
          .groupBy(payments.installment);
        if (currentPlan.length) {
          planToUse = adjustCommittedPlan(
            currentPlan,
            totalCents,
            new Map(occupiedRows.map((row) => [row.installment, Number(row.total)])),
          );
        }
      }
      await tx
        .update(customers)
        .set({
          name: input.customer.name,
          whatsapp: input.customer.whatsapp ?? currentCustomer[0].whatsapp,
          contactName: input.customer.contactName ?? currentCustomer[0].contactName,
          contactPhone: input.customer.contactPhone ?? currentCustomer[0].contactPhone,
          address: input.customer.address ?? currentCustomer[0].address,
          district: input.customer.district ?? currentCustomer[0].district,
          updatedAt: new Date(),
        })
        .where(eq(customers.id, current.customerId));
      await tx.insert(auditLogs).values({
        actorId,
        action: "customer_updated_from_invoice_amend",
        entityType: "customer",
        entityId: current.customerId,
        before: {
          name: currentCustomer[0].name,
          phone: currentCustomer[0].phone,
          whatsapp: currentCustomer[0].whatsapp,
          address: currentCustomer[0].address,
          district: currentCustomer[0].district,
        },
        after: {
          name: input.customer.name,
          phone: input.customer.phone,
          whatsapp: input.customer.whatsapp ?? currentCustomer[0].whatsapp,
          address: input.customer.address ?? currentCustomer[0].address,
          district: input.customer.district ?? currentCustomer[0].district,
        },
        requestId: c.get("requestId"),
      });
      const paidCents = Number(current.validPaidCents);
      const recomputedStatus =
        current.status === "completed"
          ? "completed"
          : paidCents >= totalCents
            ? "paid"
            : existingOrder
              ? "released"
              : paidCents > 0
                ? "partially_paid"
                : "issued";
      const [updatedInvoice] = await tx
        .update(invoices)
        .set({
          status: recomputedStatus,
          invoiceDate: input.date,
          categories: input.categories,
          salesName: input.salesName,
          supervisorName: input.supervisorName,
          discountRate: String(input.discountRate ?? Number(current.discountRate)),
          team: input.team ?? null,
          isAdditional: input.isAdditional ?? false,
          parentInvoiceId:
            input.parentInvoiceId !== undefined
              ? input.parentInvoiceId
              : current.parentInvoiceId,
          grantApplicationNumber: hasGrant
            ? input.grant?.applicationNumber
            : null,
          grantApprovedAmountCents: hasGrant
            ? input.grant?.approvedAmountCents
            : null,
          totalCents,
          notes: input.notes !== undefined ? input.notes : current.notes,
          handwrittenNumber: input.handwrittenNumber !== undefined ? (input.handwrittenNumber.trim() || null) : current.handwrittenNumber,
          handwrittenTotalCents: input.handwrittenTotalCents ?? current.handwrittenTotalCents,
          priceAdjustmentCents: adjustment.cents,
          priceAdjustmentReason: adjustment.reason,
          priceAdjustedBy: adjustment.cents !== 0 ? actorId : null,
          priceAdjustedAt: adjustment.cents !== 0 ? new Date() : null,
          currentVersion: nextVersion,
          updatedAt: new Date(),
        })
        .where(and(eq(invoices.id, invoiceId), eq(invoices.currentVersion, input.expectedVersion)))
        .returning({ id: invoices.id });
      if (!updatedInvoice) throw new VersionConflictError();
      const version = await tx
        .insert(invoiceVersions)
        .values({
          invoiceId,
          versionNo: nextVersion,
          reason: input.reason,
          createdBy: actorId,
          snapshot: {
            date: input.date,
            salesName: input.salesName,
            supervisorName: input.supervisorName,
            team: input.team ?? null,
            isAdditional: input.isAdditional ?? false,
            parentInvoiceId:
              input.parentInvoiceId !== undefined
                ? input.parentInvoiceId
                : current.parentInvoiceId,
            categories: input.categories,
            notes: input.notes ?? current.notes ?? null,
            grant: input.grant ?? null,
            customer: input.customer,
          },
        })
        .returning({ id: invoiceVersions.id });
      const autoServiceIds = await ensureAutoServices(tx, amounts, actorId, invoiceId);
      const insertedLines = await tx.insert(invoiceLines).values(
        amounts.map((line, index) => ({
          versionId: version[0].id,
          serviceId: line.serviceId ?? autoServiceIds.get(index),
          name: line.name,
          position: line.position,
          quantity: String(line.quantity),
          unit: line.unit,
          unitPriceCents: line.unitPriceCents,
          amountCents: line.amountCents,
          sortOrder: index,
          productStyleText: line.productStyleText ?? null,
          metadata: line._priceAdjustmentCents !== 0 || line.notes?.trim() || line.autoCreateService || line.commissionExcludedForSales || line.measure || line.variationKind
            ? {
                ...(line.measure ? { measure: line.measure, length: line.length, width: line.width, dimensionUnit: line.dimensionUnit } : {}),
                ...(line.variationKind ? { variationKind: line.variationKind } : {}),
                ...(line._priceAdjustmentCents !== 0 ? {
                  priceAdjustmentCents: line._priceAdjustmentCents,
                  manualAmountReason: line._manualReason,
                  computedAmountCents: line._computedAmountCents,
                  overriddenBy: actorId,
                } : {}),
                ...(line.notes?.trim() ? { notes: line.notes.trim() } : {}),
                ...(line.showReasonOnInvoice && line._manualReason ? { showReasonOnInvoice: true } : {}),
                ...(line.autoCreateService ? { autoCreateService: true } : {}),
                ...(line.commissionExcludedForSales ? { commissionExcludedForSales: true } : {}),
              }
            : null,
        })),
      ).returning({ id: invoiceLines.id });
      if (existingOrder && oldVersionLines.length) {
        const remap = new Map<string, string>();
        oldVersionLines.forEach((oldLine, index) => {
          const next = insertedLines[index];
          if (next) remap.set(oldLine.id, next.id);
        });
        const assignments = await tx
          .select({ id: workOrderAssignments.id, lineIds: workOrderAssignments.lineIds })
          .from(workOrderAssignments)
          .where(eq(workOrderAssignments.workOrderId, existingOrder.id));
        for (const assignment of assignments) {
          const remapped = (assignment.lineIds ?? []).map((lineId) => remap.get(lineId)).filter((lineId): lineId is string => Boolean(lineId));
          if (JSON.stringify(remapped) !== JSON.stringify(assignment.lineIds ?? [])) {
            await tx.update(workOrderAssignments).set({ lineIds: remapped }).where(eq(workOrderAssignments.id, assignment.id));
          }
        }
        await tx.update(workOrders).set({ versionId: version[0].id, updatedAt: new Date() }).where(eq(workOrders.id, existingOrder.id));
      }
      await tx
        .delete(invoicePaymentPlan)
        .where(eq(invoicePaymentPlan.invoiceId, invoiceId));
      await tx.insert(invoicePaymentPlan).values(
        planToUse.map((row) => ({
          invoiceId,
          ...row,
        })),
      );
      await ensureMunicipalOrder(
        tx,
        { id: invoiceId, number: current.number, categories: input.categories },
        existingOrder?.id ?? null,
        { syncLines: true },
      );
      await tx.insert(auditLogs).values({
        actorId,
        action: "invoice_amended",
        entityType: "invoice",
        entityId: invoiceId,
        before: { version: current.currentVersion, totalCents: current.totalCents },
        after: {
          version: nextVersion,
          totalCents,
          reason: input.reason,
          overrides: amounts.filter((line) => line._priceAdjustmentCents !== 0).map((line) => ({
            reason: line._manualReason,
            computedAmountCents: line._computedAmountCents,
            amountCents: line.amountCents,
            priceAdjustmentCents: line._priceAdjustmentCents,
          })),
        },
        requestId: c.get("requestId"),
      });
      });
    } catch (caught) {
      if (caught instanceof VersionConflictError) {
        return c.json(error("VERSION_CONFLICT", "此發票已被其他人更新，請重新載入。"), 409);
      }
      if (caught instanceof InvoiceLockedError) {
        return c.json(error("INVOICE_LOCKED", "此發票已關閉，不可修改。"), 409);
      }
      if (caught instanceof PaymentPlanError) {
        return c.json(error(caught.code, "修改後付款計劃不可低於已收或待核對金額。"), 422);
      }
      throw caught;
    }
    const detail = await invoiceDetail(invoiceId);
    return c.json(redactInvoiceForRole(detail, c.get("user").role), 201);
  },
);

invoicesRoute.post(
  "/reserve",
  requireAuth,
  requireCapability("invoice.create"),
  async (c) => {
    const parsed = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      salesName: z.string().trim().min(1).max(120),
      supervisorName: z.string().trim().min(1).max(120),
    }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(error("VALIDATION_ERROR", "預留發票號碼需要日期、Sales及Sales主管。"), 400);
    }
    try {
      const reservation = await getDb().transaction(async (tx) => reserveInvoiceNumber(tx, {
        ...parsed.data,
        createdBy: c.get("user").id,
        idempotencyKey: c.req.header("Idempotency-Key")?.trim() || null,
      }));
      return c.json(reservation, 201);
    } catch (caught) {
      if (caught instanceof InvoiceNumberingError) {
        return c.json(error("INVOICE_NUMBERING_ERROR", caught.message), 422);
      }
      if ((caught as { code?: string }).code === "23505") {
        return c.json(error("RESERVATION_CONFLICT", "發票號碼預留衝突，請重試。"), 409);
      }
      throw caught;
    }
  },
);

invoicesRoute.post(
  "/",
  requireAuth,
  requireCapability("invoice.create"),
  async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "發票資料不完整或不正確。",
            fields: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }
    const input = parsed.data;
    if (!input.isAdditional && input.saleCommissionEligible === false) {
      return c.json(error("SALE_COMMISSION_FLAG_NOT_ALLOWED", "只有後加單可以選擇不計 Sale 佣金。"), 422);
    }
    if (input.parentInvoiceId) {
      const [parent] = await getDb()
        .select({ id: invoices.id })
        .from(invoices)
        .where(eq(invoices.id, input.parentInvoiceId))
        .limit(1);
      if (!parent) return c.json(error("INVALID_PARENT", "找不到原單。"), 422);
    }
    const hasGrant = input.categories.includes("grant-80k");
    if (
      !hasGrant &&
      (input.grant?.applicationNumber || input.grant?.approvedAmountCents)
    ) {
      return c.json(
        error("INVALID_GRANT", "只有 8萬資助單可以填寫批核資料。"),
        422,
      );
    }
    let amounts;
    try {
      amounts = normalizeLineAmounts(input.lines, c.get("user").role);
    } catch (e) {
      if (e instanceof LinePriceError) {
        if (e.code === "PRICE_ADJUST_FORBIDDEN") return c.json(error("FORBIDDEN", "你沒有手動改價權限。"), 403);
        if (e.code === "PRICE_ADJUST_REASON_REQUIRED") return c.json(error("PRICE_ADJUST_REASON_REQUIRED", "手動改價必須填寫原因。"), 422);
        return c.json(error("INVALID_TOTAL", "項目金額必須大於 0。"), 422);
      }
      throw e;
    }
    const lineTotalCents = amounts.reduce((sum, line) => sum + line.amountCents, 0);
    const discountCents = input.discountCents ?? 0;
    if (discountCents > lineTotalCents) {
      return c.json(error("INVALID_DISCOUNT", "總折扣不可大於工程總額。"), 422);
    }
    const totalCents = lineTotalCents - discountCents;
    if (totalCents <= 0) {
      return c.json(error("INVALID_TOTAL", "發票金額必須大於 0。"), 422);
    }

    const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
    const actorId = c.get("user").id;
    const idempotencyHash = idempotencyKey
      ? createHash("sha256").update(JSON.stringify(canonicalize({ actorId, input }))).digest("hex")
      : null;
    if (idempotencyKey) {
      const existing = await getDb()
        .select({ id: invoices.id, createdBy: invoices.createdBy, hash: invoices.idempotencyHash })
        .from(invoices)
        .where(eq(invoices.idempotencyKey, idempotencyKey))
        .limit(1);
      if (existing[0]) {
        if (existing[0].createdBy !== actorId || existing[0].hash !== idempotencyHash) {
          return c.json(error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他內容。"), 409);
        }
        const detail = await invoiceDetail(existing[0].id);
        return c.json(redactInvoiceForRole(detail, c.get("user").role), 200);
      }
    }
    let resolvedPlan;
    try {
      resolvedPlan = resolvePaymentPlan(input.categories, totalCents, input.paymentPlan);
    } catch (caught) {
      const planError = planErrorResponse(caught);
      if (planError) return c.json(error(planError.code, planError.message), 422);
      throw caught;
    }
    const adjustment = { cents: -discountCents, reason: discountCents > 0 ? "總價折扣" : null };
    let numberPrefix: string;
    try {
      numberPrefix = invoiceNumberPrefix(input.salesName, input.supervisorName);
    } catch (caught) {
      if (caught instanceof InvoiceNumberingError) {
        return c.json(error("INVOICE_NUMBERING_ERROR", caught.message), 422);
      }
      throw caught;
    }
    let invoiceId = "";
    try {
    await getDb().transaction(async (tx) => {
      const existingCustomer = await tx
        .select()
        .from(customers)
        .where(eq(customers.phone, input.customer.phone))
        .limit(1);
      let customerId: string;
      if (existingCustomer[0]) {
        customerId = existingCustomer[0].id;
        await tx
          .update(customers)
          .set({
            name: input.customer.name,
            whatsapp: input.customer.whatsapp ?? existingCustomer[0].whatsapp,
            contactName: input.customer.contactName ?? existingCustomer[0].contactName,
            contactPhone: input.customer.contactPhone ?? existingCustomer[0].contactPhone,
            address: input.customer.address ?? existingCustomer[0].address,
            district: input.customer.district ?? existingCustomer[0].district,
            updatedAt: new Date(),
          })
          .where(eq(customers.id, customerId));
        await tx.insert(auditLogs).values({
          actorId,
          action: "customer_updated_from_invoice",
          entityType: "customer",
          entityId: customerId,
          before: {
            name: existingCustomer[0].name,
            phone: existingCustomer[0].phone,
            whatsapp: existingCustomer[0].whatsapp,
            address: existingCustomer[0].address,
            district: existingCustomer[0].district,
          },
          after: {
            name: input.customer.name,
            phone: input.customer.phone,
            whatsapp: input.customer.whatsapp ?? existingCustomer[0].whatsapp,
            address: input.customer.address ?? existingCustomer[0].address,
            district: input.customer.district ?? existingCustomer[0].district,
          },
          requestId: c.get("requestId"),
        });
      } else {
        const createdCustomer = await tx
          .insert(customers)
          .values({
            ...input.customer,
            createdBy: actorId,
          })
          .returning({ id: customers.id });
        customerId = createdCustomer[0].id;
      }

      let number: string;
      let reservation: any;
      if (input.invoiceNumberReservationId) {
        const [reserved] = await tx
          .select()
          .from(invoiceNumberReservations)
          .where(eq(invoiceNumberReservations.id, input.invoiceNumberReservationId))
          .for("update");
        if (!reserved) throw new InvoiceNumberingError("找不到發票號碼預留。");
        if (reserved.createdBy !== actorId) throw new InvoiceNumberingError("此發票號碼預留不屬於目前用戶。");
        if (reserved.status !== "reserved") throw new InvoiceNumberingError("此發票號碼已被使用。");
        if (
          reserved.invoiceDate !== input.date ||
          (reserved.salesName ?? "") !== (input.salesName ?? "") ||
          (reserved.supervisorName ?? "") !== (input.supervisorName ?? "")
        ) throw new InvoiceNumberingError("發票號碼預留與目前資料不一致。");
        reservation = reserved;
        number = reserved.number;
      } else {
        number = await allocateInvoiceNumber(tx, { date: input.date, prefix: numberPrefix });
      }

      const createdInvoice = await tx
        .insert(invoices)
        .values({
          number,
          customerId,
          status: "issued",
          invoiceDate: input.date,
          currentVersion: 1,
          categories: input.categories,
          salesName: input.salesName,
          supervisorName: input.supervisorName,
          discountRate: String(input.discountRate ?? 1),
          team: input.team ?? null,
          isAdditional: input.isAdditional ?? false,
          saleCommissionEligible: input.saleCommissionEligible ?? true,
          parentInvoiceId: input.parentInvoiceId ?? null,
          grantApplicationNumber: hasGrant
            ? input.grant?.applicationNumber
            : null,
          grantApprovedAmountCents: hasGrant
            ? input.grant?.approvedAmountCents
            : null,
          totalCents,
          notes: input.notes ?? null,
          handwrittenNumber: input.handwrittenNumber?.trim() || null,
          handwrittenTotalCents: input.handwrittenTotalCents ?? null,
          priceAdjustmentCents: adjustment.cents,
          priceAdjustmentReason: adjustment.reason,
          priceAdjustedBy: adjustment.cents !== 0 ? actorId : null,
          priceAdjustedAt: adjustment.cents !== 0 ? new Date() : null,
          validPaidCents: 0,
          createdBy: actorId,
          idempotencyKey,
          idempotencyHash,
        })
        .returning({ id: invoices.id });
      invoiceId = createdInvoice[0].id;

      await tx.insert(invoicePaymentPlan).values(
        resolvedPlan.map((row) => ({
          invoiceId,
          ...row,
        })),
      );

      const version = await tx
        .insert(invoiceVersions)
        .values({
          invoiceId,
          versionNo: 1,
          reason: "建立發票",
          createdBy: actorId,
          snapshot: {
            date: input.date,
            salesName: input.salesName,
            supervisorName: input.supervisorName,
            team: input.team ?? null,
            isAdditional: input.isAdditional ?? false,
            parentInvoiceId: input.parentInvoiceId ?? null,
            categories: input.categories,
            grant: input.grant ?? null,
            customer: input.customer,
          },
        })
        .returning({ id: invoiceVersions.id });

      const autoServiceIds = await ensureAutoServices(tx, amounts, actorId, invoiceId);
      await tx.insert(invoiceLines).values(
        amounts.map((line, index) => ({
          versionId: version[0].id,
          serviceId: line.serviceId ?? autoServiceIds.get(index),
          name: line.name,
          position: line.position,
          quantity: String(line.quantity),
          unit: line.unit,
          unitPriceCents: line.unitPriceCents,
          amountCents: line.amountCents,
          sortOrder: index,
          productStyleText: line.productStyleText ?? null,
          metadata: line._priceAdjustmentCents !== 0 || line.notes?.trim() || line.autoCreateService || line.measure
            ? {
                ...(line.measure ? { measure: line.measure, length: line.length, width: line.width, dimensionUnit: line.dimensionUnit } : {}),
                ...(line._priceAdjustmentCents !== 0 ? {
                  priceAdjustmentCents: line._priceAdjustmentCents,
                  manualAmountReason: line._manualReason,
                  computedAmountCents: line._computedAmountCents,
                  overriddenBy: actorId,
                } : {}),
                ...(line.notes?.trim() ? { notes: line.notes.trim() } : {}),
                ...(line.showReasonOnInvoice && line._manualReason ? { showReasonOnInvoice: true } : {}),
                ...(line.autoCreateService ? { autoCreateService: true } : {}),
              }
            : null,
        })),
      );

      await ensureMunicipalOrder(tx, { id: invoiceId, number, categories: input.categories });

      if (reservation) {
        await tx.update(invoiceNumberReservations).set({
          status: "consumed",
          consumedInvoiceId: invoiceId,
          updatedAt: new Date(),
        }).where(eq(invoiceNumberReservations.id, reservation.id));
      }
      await tx.insert(auditLogs).values({
        actorId,
        action: "invoice_created",
        entityType: "invoice",
        entityId: invoiceId,
        after: {
          number,
          totalCents,
          categories: input.categories,
          overrides: amounts.filter((line) => line._priceAdjustmentCents !== 0).map((line) => ({
            reason: line._manualReason,
            computedAmountCents: line._computedAmountCents,
            amountCents: line.amountCents,
            priceAdjustmentCents: line._priceAdjustmentCents,
          })),
        },
        requestId: c.get("requestId"),
      });
    });
    } catch (caught) {
      if (caught instanceof InvoiceNumberingError) {
        return c.json(error("INVOICE_NUMBERING_ERROR", caught.message), 422);
      }
      if ((caught as { code?: string }).code === "23505" && idempotencyKey) {
        const [existing] = await getDb()
          .select({ id: invoices.id, createdBy: invoices.createdBy, hash: invoices.idempotencyHash })
          .from(invoices)
          .where(eq(invoices.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existing && existing.createdBy === actorId && existing.hash === idempotencyHash) {
          const detail = await invoiceDetail(existing.id);
          return c.json(redactInvoiceForRole(detail, c.get("user").role), 200);
        }
        return c.json(error("IDEMPOTENCY_KEY_REUSED", "此 Idempotency-Key 已用於其他內容。"), 409);
      }
      throw caught;
    }

    const detail = await invoiceDetail(invoiceId);
    return c.json(redactInvoiceForRole(detail, c.get("user").role), 201);
  },
);

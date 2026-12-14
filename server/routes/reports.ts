import { Hono } from "hono";
import { and, desc, eq, gte, inArray, isNull, lt, lte, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "../db/client";
import {
  cancellationCases,
  customers,
  expenses,
  invoices,
  payments,
  receipts,
  workOrders,
  workOrderAssignments,
  workOrderExtraWorks,
  users,
} from "../db/schema";
import { commissionRates, invoiceCommissionShares, normalizeCommissionReversals } from "../commission";
import { allocateCommissionReversals, type CommissionReversalInput } from "../commissionReversal";
import { saleCommissionExclusionsByInvoice } from "../commissionBase";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import {
  agingBucket,
  agingDays,
  hktDate,
  hktMonthRange,
  hktPeriod,
  isValidMonth,
  shiftHktMonth,
  netBilledCents,
  netCollectedCents,
  REPORT_TIMEZONE,
  REPORT_TIMEZONE_OFFSET,
  validateDateRange,
} from "../accounting";

export const reportsRoute = new Hono<AppEnv>();

reportsRoute.get(
  "/summary",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const db = getDb();
    const [totals] = await db
      .select({
        invoiceCount: sql<number>`count(*)::int`,
        billedCents: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::bigint`,
        collectedCents: sql<number>`coalesce(sum(${invoices.validPaidCents}), 0)::bigint`,
        outstandingCents: sql<number>`coalesce(sum(case when ${invoices.status} in ('issued','partially_paid','paid','released','completed') then greatest(${invoices.totalCents} - ${invoices.validPaidCents}, 0) else 0 end), 0)::bigint`,
      })
      .from(invoices)
      .where(sql`${invoices.status} <> 'voided'`);
    const [refund] = await db
      .select({ refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::bigint` })
      .from(cancellationCases)
      .innerJoin(invoices, eq(cancellationCases.invoiceId, invoices.id))
      .where(and(eq(cancellationCases.status, "completed"), sql`${invoices.status} <> 'voided'`));
    const refundedCents = Number(refund?.refundedCents ?? 0);
    const statuses = await db
      .select({
        status: invoices.status,
        count: sql<number>`count(*)::int`,
        totalCents: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::bigint`,
      })
      .from(invoices)
      .groupBy(invoices.status);
    const recent = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .orderBy(desc(invoices.createdAt))
      .limit(10);
    const billedCents = Number(totals.billedCents);
    const collectedCents = Number(totals.collectedCents);
    const outstandingCents = Number(totals.outstandingCents);
    return c.json({
      totals: {
        ...totals,
        billedCents,
        collectedCents,
        outstandingCents,
        refundedCents,
        netBilledCents: netBilledCents(billedCents, refundedCents),
        netCollectedCents: netCollectedCents(collectedCents, refundedCents),
      },
      statuses: statuses.map((row) => ({ ...row, totalCents: Number(row.totalCents) })),
      recent,
    });
  },
);

reportsRoute.get(
  "/business-orders",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const month = c.req.query("month");
    const statusFilter = c.req.query("status") ?? "all";
    const db = getDb();
    const conditions = [];
    const saleExclusions = await saleCommissionExclusionsByInvoice(db);
    if (month) conditions.push(sql`to_char(${invoices.createdAt} AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') = ${month}`);
    const invoiceRows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        categories: invoices.categories,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        saleCommissionEligible: invoices.saleCommissionEligible,
        salesName: invoices.salesName,
        supervisorName: invoices.supervisorName,
        discountRate: invoices.discountRate,
        team: invoices.team,
        createdAt: invoices.createdAt,
        customerName: customers.name,
        customerPhone: customers.phone,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(invoices.createdAt))
      .limit(500);
    const orderRows = await db
      .select({ id: workOrders.id, invoiceId: workOrders.invoiceId, number: workOrders.number, status: workOrders.status })
      .from(workOrders);
    const assignmentRows = await db
      .select({
        workOrderId: workOrderAssignments.workOrderId,
        feeCents: workOrderAssignments.feeCents,
        materialDeductionAmountCents: workOrderAssignments.materialDeductionAmountCents,
        projectCommissionEnabled: workOrderAssignments.projectCommissionEnabled,
        projectCommissionCents: workOrderAssignments.projectCommissionCents,
      })
      .from(workOrderAssignments);
    const extraRows = await db
      .select({ workOrderId: workOrderExtraWorks.workOrderId, priceCents: workOrderExtraWorks.priceCents })
      .from(workOrderExtraWorks);
    const orderByInvoice = new Map(orderRows.map((order) => [order.invoiceId, order]));
    const expenseByOrder = new Map<string, number>();
    for (const assignment of assignmentRows) {
      const projectCommissionCents = assignment.projectCommissionEnabled ? assignment.projectCommissionCents : 0;
      const netFeeCents = Math.max(0, assignment.feeCents - assignment.materialDeductionAmountCents + projectCommissionCents);
      expenseByOrder.set(assignment.workOrderId, (expenseByOrder.get(assignment.workOrderId) ?? 0) + netFeeCents);
    }
    for (const extra of extraRows) {
      expenseByOrder.set(extra.workOrderId, (expenseByOrder.get(extra.workOrderId) ?? 0) + extra.priceCents);
    }
    const [head] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.role, "supervisor"), eq(users.team, "A"), eq(users.active, true)))
      .limit(1);
    const rows = invoiceRows.map((invoice) => {
      const order = orderByInvoice.get(invoice.id);
      const expensesCents = order ? expenseByOrder.get(order.id) ?? 0 : 0;
      const voided = ["voided", "refunded", "partially_refunded"].includes(invoice.status);
      const completed = order?.status === "completed";
      return {
        id: invoice.id,
        invoiceNumber: invoice.number,
        orderNumber: order?.number ?? null,
        createdAt: invoice.createdAt,
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        salesName: invoice.salesName,
        category: invoice.categories.includes("grant-80k") ? "8萬資助" : invoice.categories.includes("group-buy") ? "團購" : "自費",
        totalCents: invoice.totalCents,
        validPaidCents: invoice.validPaidCents,
        expensesCents,
        grossProfitCents: invoice.totalCents - expensesCents,
        margin: invoice.totalCents ? Number((((invoice.totalCents - expensesCents) / invoice.totalCents) * 100).toFixed(1)) : 0,
        commissionCents: invoiceCommissionShares(
          {
            totalCents: invoice.totalCents,
            salesName: invoice.salesName,
            supervisorName: invoice.supervisorName,
            team: invoice.team,
            discountRate: invoice.discountRate,
            saleCommissionEligible: invoice.saleCommissionEligible,
          },
          head?.name ?? null,
          saleExclusions.get(invoice.id) ?? 0,
        ).reduce((sum, share) => sum + share.amountCents, 0),
        voided,
        completed,
        status: voided ? "voided" : completed ? "completed" : "ongoing",
      };
    });
    const filtered = statusFilter === "all" ? rows : rows.filter((row) => row.status === statusFilter);
    return c.json(filtered);
  },
);

reportsRoute.get(
  "/ar-aging",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const asOf = c.req.query("asOf") ?? hktDate(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "asOf 必須為 YYYY-MM-DD。" } }, 400);
    }
    const asOfDate = new Date(`${asOf}T00:00:00Z`);
    if (Number.isNaN(asOfDate.getTime()) || asOfDate.toISOString().slice(0, 10) !== asOf) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "asOf 不是有效日期。" } }, 400);
    }
    const db = getDb();
    const invoiceRows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(and(
        sql`${invoices.status} in ('issued','partially_paid','paid','released','completed')`,
        sql`${invoices.totalCents} - ${invoices.validPaidCents} > 0`,
      ))
      .orderBy(invoices.createdAt);
    const rows = invoiceRows.map((invoice) => {
      const outstandingCents = Math.max(0, invoice.totalCents - invoice.validPaidCents);
      const invoiceDate = hktDate(invoice.createdAt);
      const ageDays = agingDays(asOf, invoiceDate);
      const bucket = agingBucket(ageDays);
      return {
        id: invoice.id,
        number: invoice.number,
        status: invoice.status,
        customerName: invoice.customerName,
        invoiceDate: hktDate(invoice.createdAt),
        totalCents: invoice.totalCents,
        validPaidCents: invoice.validPaidCents,
        outstandingCents,
        ageDays,
        bucket,
      };
    }).sort((a, b) => b.ageDays - a.ageDays || b.outstandingCents - a.outstandingCents);
    const bucketDefinitions = [
      { key: "0-30", label: "0–30 日" },
      { key: "31-60", label: "31–60 日" },
      { key: "61-90", label: "61–90 日" },
      { key: "90+", label: "90 日以上" },
    ];
    const buckets = bucketDefinitions.map((definition) => {
      const bucketRows = rows.filter((row) => row.bucket === definition.key);
      return {
        ...definition,
        count: bucketRows.length,
        outstandingCents: bucketRows.reduce((sum, row) => sum + row.outstandingCents, 0),
      };
    });
    return c.json({
      asOf,
      timezone: REPORT_TIMEZONE,
      basedOn: "invoice_date",
      totalOutstandingCents: rows.reduce((sum, row) => sum + row.outstandingCents, 0),
      buckets,
      rows,
    });
  },
);

reportsRoute.get(
  "/cashflow",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const range = validateDateRange(c.req.query("from"), c.req.query("to"));
    if (!range.ok) return c.json({ error: { code: "VALIDATION_ERROR", message: range.message } }, 400);
    const groupBy = c.req.query("groupBy") ?? "month";
    if (groupBy !== "month" && groupBy !== "day") {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "groupBy 只接受 month 或 day。" } }, 400);
    }
    const db = getDb();
    const cashRows = await db
      .select({ amountCents: payments.amountCents, paidAt: payments.paidAt, custody: payments.custody })
      .from(payments)
      .where(and(eq(payments.status, "valid"), gte(payments.paidAt, range.from), lte(payments.paidAt, range.to)));
    const refundRows = await db
      .select({ amountCents: cancellationCases.refundAmountCents, completedAt: cancellationCases.completedAt })
      .from(cancellationCases)
      .where(and(
        eq(cancellationCases.status, "completed"),
        sql`${cancellationCases.completedAt} >= ${`${range.from}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz`,
        sql`${cancellationCases.completedAt} < (${`${range.to}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz + interval '1 day')`,
      ));
    const receiptRows = await db
      .select({ amountCents: receipts.amountCents, issuedAt: receipts.issuedAt })
      .from(receipts)
      .where(and(
        sql`${receipts.issuedAt} >= ${`${range.from}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz`,
        sql`${receipts.issuedAt} < (${`${range.to}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz + interval '1 day')`,
      ));
    const expenseRows = await db
      .select({ amountCents: expenses.amountCents, paidAt: expenses.paidAt, category: expenses.category })
      .from(expenses)
      .where(and(
        isNull(expenses.voidedAt),
        sql`(${expenses.category} <> 'commission' or ${expenses.commissionPayoutId} is not null)`,
        gte(expenses.paidAt, range.from),
        lte(expenses.paidAt, range.to),
      ));
    const periodMap = new Map<string, { cashInCents: number; refundsOutCents: number; expensesOutCents: number }>();
    const addPeriod = (period: string, field: "cashInCents" | "refundsOutCents" | "expensesOutCents", amount: number) => {
      const row = periodMap.get(period) ?? { cashInCents: 0, refundsOutCents: 0, expensesOutCents: 0 };
      row[field] += amount;
      periodMap.set(period, row);
    };
    const custodyMap = new Map<string, number>([["company", 0], ["sales", 0]]);
    for (const row of cashRows) {
      addPeriod(groupBy === "month" ? row.paidAt.slice(0, 7) : row.paidAt, "cashInCents", row.amountCents);
      custodyMap.set(row.custody, (custodyMap.get(row.custody) ?? 0) + row.amountCents);
    }
    for (const row of refundRows) {
      if (!row.completedAt) continue;
      addPeriod(hktPeriod(row.completedAt, groupBy), "refundsOutCents", row.amountCents);
    }
    for (const row of expenseRows) {
      addPeriod(groupBy === "month" ? row.paidAt.slice(0, 7) : row.paidAt, "expensesOutCents", row.amountCents);
    }
    const cashInCents = cashRows.reduce((sum, row) => sum + row.amountCents, 0);
    const refundsOutCents = refundRows.reduce((sum, row) => sum + row.amountCents, 0);
    const expensesOutCents = expenseRows.reduce((sum, row) => sum + row.amountCents, 0);
    return c.json({
      from: range.from,
      to: range.to,
      timezone: REPORT_TIMEZONE,
      summary: {
        cashInCents,
        refundsOutCents,
        expensesOutCents,
        netCashCents: cashInCents - refundsOutCents - expensesOutCents,
        paymentsCount: cashRows.length,
        refundsCount: refundRows.length,
        expensesCount: expenseRows.length,
        receiptsIssuedCents: receiptRows.reduce((sum, row) => sum + row.amountCents, 0),
      },
      byPeriod: [...periodMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([period, row]) => ({ period, ...row, netCashCents: row.cashInCents - row.refundsOutCents - row.expensesOutCents })),
      byCustody: [...custodyMap.entries()].map(([custody, value]) => ({ custody, cashInCents: value })),
    });
  },
);

reportsRoute.get(
  "/refunds",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const range = validateDateRange(c.req.query("from"), c.req.query("to"));
    if (!range.ok) return c.json({ error: { code: "VALIDATION_ERROR", message: range.message } }, 400);
    const status = c.req.query("status") ?? "completed";
    if (status !== "completed" && status !== "all") {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "status 只接受 completed 或 all。" } }, 400);
    }
    const db = getDb();
    const createdByUser = alias(users, "refund_created_by");
    const completedByUser = alias(users, "refund_completed_by");
    const dateField = status === "completed" ? cancellationCases.completedAt : cancellationCases.createdAt;
    const conditions = [
      sql`${dateField} >= ${`${range.from}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz`,
      sql`${dateField} < (${`${range.to}T00:00:00${REPORT_TIMEZONE_OFFSET}`}::timestamptz + interval '1 day')`,
    ];
    if (status === "completed") conditions.push(eq(cancellationCases.status, "completed"));
    const rows = await db
      .select({
        caseId: cancellationCases.id,
        invoiceId: invoices.id,
        invoiceNumber: invoices.number,
        customerName: customers.name,
        status: cancellationCases.status,
        completedAt: cancellationCases.completedAt,
        createdAt: cancellationCases.createdAt,
        refundAmountCents: cancellationCases.refundAmountCents,
        deductionsCents: cancellationCases.deductionsCents,
        bankName: cancellationCases.bankName,
        transferReference: cancellationCases.transferReference,
        createdByName: createdByUser.name,
        completedByName: completedByUser.name,
      })
      .from(cancellationCases)
      .innerJoin(invoices, eq(cancellationCases.invoiceId, invoices.id))
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .leftJoin(createdByUser, eq(cancellationCases.createdBy, createdByUser.id))
      .leftJoin(completedByUser, eq(cancellationCases.completedBy, completedByUser.id))
      .where(and(...conditions))
      .orderBy(desc(cancellationCases.completedAt), desc(cancellationCases.createdAt));
    const completedRows = rows.filter((row) => row.status === "completed");
    const pendingRows = rows.filter((row) => row.status !== "completed");
    return c.json({
      from: range.from,
      to: range.to,
      timezone: REPORT_TIMEZONE,
      summary: {
        count: rows.length,
        refundAmountCents: rows.reduce((sum, row) => sum + row.refundAmountCents, 0),
        deductionsCents: rows.reduce((sum, row) => sum + row.deductionsCents, 0),
        completedCount: completedRows.length,
        completedRefundAmountCents: completedRows.reduce((sum, row) => sum + row.refundAmountCents, 0),
        pendingCount: pendingRows.length,
        pendingRefundAmountCents: pendingRows.reduce((sum, row) => sum + row.refundAmountCents, 0),
      },
      rows,
    });
  },
);

reportsRoute.get(
  "/commissions",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const month = c.req.query("month") ?? hktDate(new Date()).slice(0, 7);
    if (!isValidMonth(month)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "月份格式不正確。" } }, 400);
    }
    const basis = c.req.query("basis") ?? "invoice";
    if (basis !== "invoice" && basis !== "collected") {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "basis 只接受 invoice 或 collected。" } }, 400);
    }
    const db = getDb();
    const invoiceRows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        salesName: invoices.salesName,
        supervisorName: invoices.supervisorName,
        team: invoices.team,
        discountRate: invoices.discountRate,
        saleCommissionEligible: invoices.saleCommissionEligible,
        status: invoices.status,
        createdAt: invoices.createdAt,
        customerName: customers.name,
        orderNumber: workOrders.number,
      })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .leftJoin(workOrders, eq(workOrders.invoiceId, invoices.id))
      .where(sql`to_char(${invoices.createdAt} AT TIME ZONE 'Asia/Hong_Kong', 'YYYY-MM') = ${month}`);
    const saleExclusions = await saleCommissionExclusionsByInvoice(db);
    const refundRows = await db
      .select({ invoiceId: cancellationCases.invoiceId, refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::bigint` })
      .from(cancellationCases)
      .where(eq(cancellationCases.status, "completed"))
      .groupBy(cancellationCases.invoiceId);
    const refundByInvoice = new Map(refundRows.map((row) => [row.invoiceId, Number(row.refundedCents)]));
    const reversalRows = await db
      .select({ invoiceId: cancellationCases.invoiceId, commissionReversals: cancellationCases.commissionReversals })
      .from(cancellationCases)
      .where(eq(cancellationCases.status, "completed"));
    const reversalsByInvoice = new Map<string, CommissionReversalInput[]>();
    let dataQualityWarning = false;
    let skippedReversalCount = 0;
    let unallocatedReversalCents = 0;
    for (const row of reversalRows) {
      const entries: CommissionReversalInput[] = [];
      for (const item of normalizeCommissionReversals(row.commissionReversals)) {
        const name = typeof item.actorName === "string" ? item.actorName.trim() : "";
        const role = typeof item.role === "string" ? item.role : null;
        const amountCents = typeof item.amountCents === "number"
          ? item.amountCents
          : typeof item.amount === "number"
            ? Math.round(item.amount * 100)
            : NaN;
        if (!name || !Number.isFinite(amountCents)) {
          dataQualityWarning = true;
          skippedReversalCount += 1;
          continue;
        }
        entries.push({ name, role, amountCents });
      }
      reversalsByInvoice.set(row.invoiceId, entries);
    }
    const [head] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.role, "supervisor"), eq(users.team, "A"), eq(users.active, true)))
      .limit(1);
    const rows = invoiceRows
      .filter((invoice) => invoice.status !== "voided")
      .flatMap((invoice) => {
        const rates = commissionRates(invoice);
        const refunded = refundByInvoice.get(invoice.id) ?? 0;
        const netCollected = Math.max(0, invoice.validPaidCents - refunded);
        const baseCents = basis === "invoice" ? invoice.totalCents : netCollected;
        const eligible = invoice.saleCommissionEligible;
        const saleBaseCents = eligible ? Math.max(0, baseCents - (saleExclusions.get(invoice.id) ?? 0)) : 0;
        const roleItems = [
          { role: "sales" as const, name: invoice.salesName, rate: eligible ? rates.sales : 0, baseCents: saleBaseCents },
          { role: "supervisor" as const, name: invoice.supervisorName, rate: eligible ? rates.supervisor : 0, baseCents },
          { role: "head" as const, name: eligible && rates.head > 0 ? head?.name ?? null : null, rate: eligible ? rates.head : 0, baseCents },
        ]
          .filter((item) => Boolean(item.name?.trim()) && item.rate > 0)
          .map((item) => ({
            ...item,
            name: item.name!.trim(),
            commissionCents: Math.round(item.baseCents * item.rate),
          }));
        const allocation = allocateCommissionReversals(
          reversalsByInvoice.get(invoice.id) ?? [],
          roleItems.map((item) => ({ role: item.role, name: item.name, commissionCents: item.commissionCents })),
        );
        if (allocation.warningCount > 0) dataQualityWarning = true;
        unallocatedReversalCents += allocation.unallocatedCents;
        return roleItems.map((item) => {
          const reversalCents = basis === "collected" ? 0 : allocation.allocations.get(`${item.role}|${item.name}`) ?? 0;
          return {
            invoiceId: invoice.id,
            invoiceNumber: invoice.number,
            createdAt: invoice.createdAt,
            customerName: invoice.customerName,
            orderNumber: invoice.orderNumber,
            team: invoice.team,
            totalCents: invoice.totalCents,
            salesName: invoice.salesName,
            supervisorName: invoice.supervisorName,
            headName: head?.name ?? null,
            beneficiaryName: item.name,
            role: item.role,
            rate: item.rate,
            baseCents: item.baseCents,
            commissionCents: item.commissionCents,
            reversalCents,
            netCommissionCents: item.commissionCents - reversalCents,
          };
        });
      });
    const summary = {
      commissionCents: rows.reduce((sum, row) => sum + row.commissionCents, 0),
      reversalCents: rows.reduce((sum, row) => sum + row.reversalCents, 0),
      netCommissionCents: rows.reduce((sum, row) => sum + row.netCommissionCents, 0),
      rowCount: rows.length,
    };
    return c.json({
      month,
      basis,
      timezone: REPORT_TIMEZONE,
      summary,
      rows,
      skippedReversalCount,
      unallocatedReversalCents,
      ...(dataQualityWarning ? { dataQualityWarning: "部分佣金 reversal 格式不完整或未能分配。" } : {}),
    });
  },
);

reportsRoute.get(
  "/accounting",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const month = c.req.query("month") ?? hktDate(new Date()).slice(0, 7);
    if (!isValidMonth(month)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "月份格式不正確。" } }, 400);
    }
    const db = getDb();
    const rangeStart = hktMonthRange(shiftHktMonth(month, -5)).start;
    const rangeEnd = hktMonthRange(month).end;
    const monthInvoices = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
        categories: invoices.categories,
        salesName: invoices.salesName,
        supervisorName: invoices.supervisorName,
        discountRate: invoices.discountRate,
        team: invoices.team,
        saleCommissionEligible: invoices.saleCommissionEligible,
        status: invoices.status,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(and(gte(invoices.createdAt, rangeStart), lt(invoices.createdAt, rangeEnd)));
    const saleExclusions = await saleCommissionExclusionsByInvoice(db);
    const refundRows = await db
      .select({
        invoiceId: cancellationCases.invoiceId,
        refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::bigint`,
      })
      .from(cancellationCases)
      .where(eq(cancellationCases.status, "completed"))
      .groupBy(cancellationCases.invoiceId);
    const refundByInvoice = new Map(refundRows.map((row) => [row.invoiceId, Number(row.refundedCents)]));
    const reversalRows = await db
      .select({ invoiceId: cancellationCases.invoiceId, commissionReversals: cancellationCases.commissionReversals })
      .from(cancellationCases)
      .where(eq(cancellationCases.status, "completed"));
    const commissionReversalByInvoice = new Map<string, number>();
    const reversalEntriesByInvoice = new Map<string, CommissionReversalInput[]>();
    let skippedReversalCount = 0;
    let unallocatedReversalCents = 0;
    for (const row of reversalRows) {
      let total = 0;
      const entries: CommissionReversalInput[] = [];
      for (const item of normalizeCommissionReversals(row.commissionReversals)) {
        const name = typeof item.actorName === "string" ? item.actorName.trim() : "";
        const role = typeof item.role === "string" ? item.role : null;
        const amount = typeof item.amountCents === "number"
          ? item.amountCents
          : typeof item.amount === "number"
            ? Math.round(item.amount * 100)
            : NaN;
        if (!name || !Number.isFinite(amount)) {
          skippedReversalCount += 1;
          continue;
        }
        entries.push({ name, role, amountCents: amount });
        total += amount;
      }
      reversalEntriesByInvoice.set(row.invoiceId, entries);
      commissionReversalByInvoice.set(row.invoiceId, total);
    }
    const [cashExpenseTotal] = await db
      .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::bigint` })
      .from(expenses)
      .where(and(
        isNull(expenses.voidedAt),
        sql`(${expenses.category} <> 'commission' or ${expenses.commissionPayoutId} is not null)`,
        sql`to_char(${expenses.paidAt}, 'YYYY-MM') = ${month}`,
      ));
    const cashExpensesCents = Number(cashExpenseTotal?.total ?? 0);
    // Accrual P&L: project costs are accrued from work orders. Non-project
    // overhead is recognised in the month it is recorded; contractor fees
    // already accrued through a work order are excluded to avoid double count.
    const [overheadAccrualTotal] = await db
      .select({ total: sql<number>`coalesce(sum(${expenses.amountCents}), 0)::bigint` })
      .from(expenses)
      .where(and(
        isNull(expenses.voidedAt),
        sql`(${expenses.category} <> 'commission' or ${expenses.commissionPayoutId} is not null)`,
        sql`to_char(${expenses.paidAt}, 'YYYY-MM') = ${month}`,
        or(
          inArray(expenses.category, ["materials", "other"]),
          and(eq(expenses.category, "contractor_fee"), isNull(expenses.workOrderId)),
        ),
      ));
    const overheadAccrualCents = Number(overheadAccrualTotal?.total ?? 0);
    const orderRows = await db
      .select({ id: workOrders.id, invoiceId: workOrders.invoiceId, number: workOrders.number, status: workOrders.status })
      .from(workOrders);
    const assignmentRows = await db
      .select({
        workOrderId: workOrderAssignments.workOrderId,
        feeCents: workOrderAssignments.feeCents,
        materialDeductionAmountCents: workOrderAssignments.materialDeductionAmountCents,
        projectCommissionEnabled: workOrderAssignments.projectCommissionEnabled,
        projectCommissionCents: workOrderAssignments.projectCommissionCents,
      })
      .from(workOrderAssignments);
    const extraRows = await db
      .select({ workOrderId: workOrderExtraWorks.workOrderId, priceCents: workOrderExtraWorks.priceCents })
      .from(workOrderExtraWorks);
    const orderByInvoice = new Map(orderRows.map((order) => [order.invoiceId, order]));
    const expenseByOrder = new Map<string, number>();
    for (const assignment of assignmentRows) {
      const projectCommissionCents = assignment.projectCommissionEnabled ? assignment.projectCommissionCents : 0;
      const netFeeCents = Math.max(0, assignment.feeCents - assignment.materialDeductionAmountCents + projectCommissionCents);
      expenseByOrder.set(assignment.workOrderId, (expenseByOrder.get(assignment.workOrderId) ?? 0) + netFeeCents);
    }
    for (const extra of extraRows) {
      expenseByOrder.set(extra.workOrderId, (expenseByOrder.get(extra.workOrderId) ?? 0) + extra.priceCents);
    }
    const categoryName = (categories: string[]) =>
      categories.includes("grant-80k") ? "8萬資助" : categories.includes("group-buy") ? "團購" : "自費";
    const [head] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.role, "supervisor"), eq(users.team, "A"), eq(users.active, true)))
      .limit(1);
    const jobs = monthInvoices
      .filter((invoice) => hktPeriod(invoice.createdAt, "month") === month)
      .filter((invoice) => invoice.status !== "voided")
      .map((invoice) => {
        const order = orderByInvoice.get(invoice.id);
        const expensesCents = order ? expenseByOrder.get(order.id) ?? 0 : 0;
        const refundedCents = refundByInvoice.get(invoice.id) ?? 0;
        const netRevenueCents = netBilledCents(invoice.totalCents, refundedCents);
        const netCollectedJobCents = netCollectedCents(invoice.validPaidCents, refundedCents);
        const outstandingCents = refundedCents > 0 || ["refunded", "partially_refunded"].includes(invoice.status)
          ? 0
          : Math.max(0, invoice.totalCents - invoice.validPaidCents);
        const grossProfitCents = netRevenueCents - expensesCents;
        const rates = commissionRates({
          totalCents: invoice.totalCents,
          salesName: invoice.salesName,
          supervisorName: invoice.supervisorName,
          team: invoice.team,
          discountRate: invoice.discountRate,
        });
        const eligible = invoice.saleCommissionEligible;
        const salesBaseCents = eligible ? Math.max(0, invoice.totalCents - (saleExclusions.get(invoice.id) ?? 0)) : 0;
        const salesCommissionCents = invoice.salesName && eligible ? Math.round(salesBaseCents * rates.sales) : 0;
        const supervisorCommissionCents = invoice.supervisorName && eligible ? Math.round(invoice.totalCents * rates.supervisor) : 0;
        const headCommissionCents = eligible && rates.head > 0 && head?.name ? Math.round(invoice.totalCents * rates.head) : 0;
        const missingTeam = rates.missingTeam;
        const commissionCents = salesCommissionCents + supervisorCommissionCents + headCommissionCents;
        const commissionReversalCents = commissionReversalByInvoice.get(invoice.id) ?? 0;
        const netCommissionCents = commissionCents - commissionReversalCents;
        const roleItems = [
          { role: "sales" as const, rate: rates.sales, name: invoice.salesName, commissionCents: salesCommissionCents },
          { role: "supervisor" as const, rate: rates.supervisor, name: invoice.supervisorName, commissionCents: supervisorCommissionCents },
          { role: "head" as const, rate: rates.head, name: rates.head > 0 ? head?.name ?? null : null, commissionCents: headCommissionCents },
        ].filter((item) => Boolean(item.name?.trim()) && item.rate > 0);
        const reversalAllocation = allocateCommissionReversals(
          reversalEntriesByInvoice.get(invoice.id) ?? [],
          roleItems.map((item) => ({ role: item.role, name: item.name!.trim(), commissionCents: item.commissionCents })),
        );
        unallocatedReversalCents += reversalAllocation.unallocatedCents;
        const salesReversalCents = invoice.salesName
          ? reversalAllocation.allocations.get(`${"sales"}|${invoice.salesName.trim()}`) ?? 0
          : 0;
        return {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          orderNumber: order?.number ?? null,
          customerName: invoice.customerName,
          salesName: invoice.salesName ?? "—",
          category: categoryName(invoice.categories),
          createdAt: invoice.createdAt,
          team: invoice.team ?? null,
          discountRate: Number(invoice.discountRate ?? 1),
          salesRate: rates.sales,
          supervisorRate: rates.supervisor,
          headRate: rates.head,
          revenueCents: invoice.totalCents,
          refundedCents,
          netRevenueCents,
          collectedCents: invoice.validPaidCents,
          netCollectedCents: netCollectedJobCents,
          outstandingCents,
          expensesCents,
          grossProfitCents,
          margin: netRevenueCents ? Number(((grossProfitCents / netRevenueCents) * 100).toFixed(1)) : 0,
          commissionCents,
          commissionReversalCents,
          netCommissionCents,
          salesReversalCents,
          salesCommissionCents,
          supervisorCommissionCents,
          headCommissionCents,
          missingTeam,
          completed: order?.status === "completed",
        };
      });
    const sum = (key: keyof (typeof jobs)[number]) => jobs.reduce((total, job) => total + Number(job[key] ?? 0), 0);
    const salesMap = new Map<string, { name: string; jobCount: number; revenueCents: number; collectedCents: number; salesCommissionCents: number; supervisorCommissionCents: number; headCommissionCents: number; commissionCents: number; netCommissionCents: number; missingTeamCount: number }>();
    for (const job of jobs) {
      const name = job.salesName?.trim() || "未指定 Sales";
      const row = salesMap.get(name) ?? { name, jobCount: 0, revenueCents: 0, collectedCents: 0, salesCommissionCents: 0, supervisorCommissionCents: 0, headCommissionCents: 0, commissionCents: 0, netCommissionCents: 0, missingTeamCount: 0 };
      row.jobCount += 1;
      row.revenueCents += job.revenueCents;
      row.collectedCents += job.collectedCents;
      row.salesCommissionCents += job.salesCommissionCents;
      row.supervisorCommissionCents += job.supervisorCommissionCents;
      row.headCommissionCents += job.headCommissionCents;
      row.commissionCents += job.commissionCents;
      row.netCommissionCents += job.salesCommissionCents - job.salesReversalCents;
      if (job.missingTeam) row.missingTeamCount += 1;
      salesMap.set(name, row);
    }
    const sales = [...salesMap.values()].sort((a, b) => b.commissionCents - a.commissionCents);
    const turnoverCents = sum("revenueCents");
    const refundedCents = sum("refundedCents");
    const netTurnoverCents = sum("netRevenueCents");
    const collectedCents = sum("collectedCents");
    const netCollectedTotalCents = sum("netCollectedCents");
    const outstandingCents = sum("outstandingCents");
    const expensesCents = sum("expensesCents");
    const commissionsCents = sum("commissionCents");
    const commissionReversalsCents = sum("commissionReversalCents");
    const netCommissionsCents = sum("netCommissionCents");
    const accruedTotalExpensesCents = expensesCents + overheadAccrualCents + netCommissionsCents;
    const accrualNetProfitCents = netTurnoverCents - accruedTotalExpensesCents;
    const cashNetProfitCents = netCollectedTotalCents - cashExpensesCents;
    const dataQualityWarnings: string[] = [];
    if (skippedReversalCount > 0) dataQualityWarnings.push(`有 ${skippedReversalCount} 筆佣金 reversal 格式不完整，已跳過。`);
    if (unallocatedReversalCents > 0) dataQualityWarnings.push(`有 HK$${(unallocatedReversalCents / 100).toFixed(2)} 佣金 reversal 未能分配。`);
    if (jobs.some((job) => job.refundedCents > job.collectedCents)) {
      dataQualityWarnings.push("有退款金額高於已收金額的資料，淨收款已以 0 為下限。");
    }
    const trend = Array.from({ length: 6 }, (_, index) => {
      const key = shiftHktMonth(month, -(5 - index));
      const rows = monthInvoices.filter((invoice) => hktPeriod(invoice.createdAt, "month") === key && invoice.status !== "voided");
      const revenue = rows.reduce((total, invoice) => total + invoice.totalCents, 0);
      const refunded = rows.reduce((total, invoice) => total + (refundByInvoice.get(invoice.id) ?? 0), 0);
      const expense = rows.reduce((total, invoice) => {
        const order = orderByInvoice.get(invoice.id);
        return total + (order ? expenseByOrder.get(order.id) ?? 0 : 0);
      }, 0);
      return {
        month: key,
        turnoverCents: revenue,
        refundedCents: refunded,
        netRevenueCents: netBilledCents(revenue, refunded),
        expensesCents: expense,
        grossProfitCents: netBilledCents(revenue, refunded) - expense,
      };
    });
    return c.json({
      month,
      timezone: REPORT_TIMEZONE,
      turnoverCents,
      refundedCents,
      netTurnoverCents,
      collectedCents,
      netCollectedCents: netCollectedTotalCents,
      outstandingCents,
      expensesCents,
      overheadAccrualCents,
      cashExpensesCents,
      accruedTotalExpensesCents,
      plBasis: "accrual",
      grossProfitCents: netTurnoverCents - expensesCents,
      commissionsCents,
      commissionReversalsCents,
      netCommissionsCents,
      accrualNetProfitCents,
      cashNetProfitCents,
      netProfitCents: accrualNetProfitCents,
      netProfitDeprecated: "Use accrualNetProfitCents; netProfitCents is an alias on the accrual basis.",
      skippedReversalCount,
      unallocatedReversalCents,
      dataQualityWarnings,
      jobCount: jobs.length,
      completedJobs: jobs.filter((job) => job.completed).length,
      jobs,
      sales,
      months: trend,
    });
  },
);

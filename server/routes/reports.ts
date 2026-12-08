import { Hono } from "hono";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "../db/client";
import {
  cancellationCases,
  customers,
  invoices,
  payments,
  receipts,
  workOrders,
  workOrderAssignments,
  workOrderExtraWorks,
  users,
} from "../db/schema";
import { commissionRates, commissionTotalCents } from "../commission";
import type { AppEnv } from "../auth";
import { requireAuth } from "../auth";
import { requireCapability } from "../guards";
import {
  hktDate,
  hktPeriod,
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
        billedCents: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::int`,
        collectedCents: sql<number>`coalesce(sum(${invoices.validPaidCents}), 0)::int`,
        outstandingCents: sql<number>`coalesce(sum(case when ${invoices.status} in ('issued','partially_paid','paid','released','completed') then greatest(${invoices.totalCents} - ${invoices.validPaidCents}, 0) else 0 end), 0)::int`,
      })
      .from(invoices)
      .where(sql`${invoices.status} <> 'voided'`);
    const [refund] = await db
      .select({ refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::int` })
      .from(cancellationCases)
      .innerJoin(invoices, eq(cancellationCases.invoiceId, invoices.id))
      .where(and(eq(cancellationCases.status, "completed"), sql`${invoices.status} <> 'voided'`));
    const refundedCents = Number(refund?.refundedCents ?? 0);
    const statuses = await db
      .select({
        status: invoices.status,
        count: sql<number>`count(*)::int`,
        totalCents: sql<number>`coalesce(sum(${invoices.totalCents}), 0)::int`,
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
    return c.json({
      totals: {
        ...totals,
        refundedCents,
        netBilledCents: netBilledCents(Number(totals.billedCents), refundedCents),
        netCollectedCents: netCollectedCents(Number(totals.collectedCents), refundedCents),
      },
      statuses,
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
    if (month) conditions.push(sql`to_char(${invoices.createdAt}, 'YYYY-MM') = ${month}`);
    const invoiceRows = await db
      .select({
        id: invoices.id,
        number: invoices.number,
        status: invoices.status,
        categories: invoices.categories,
        totalCents: invoices.totalCents,
        validPaidCents: invoices.validPaidCents,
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
      .select({ workOrderId: workOrderAssignments.workOrderId, feeCents: workOrderAssignments.feeCents })
      .from(workOrderAssignments);
    const extraRows = await db
      .select({ workOrderId: workOrderExtraWorks.workOrderId, priceCents: workOrderExtraWorks.priceCents })
      .from(workOrderExtraWorks);
    const orderByInvoice = new Map(orderRows.map((order) => [order.invoiceId, order]));
    const expenseByOrder = new Map<string, number>();
    for (const assignment of assignmentRows) {
      expenseByOrder.set(assignment.workOrderId, (expenseByOrder.get(assignment.workOrderId) ?? 0) + assignment.feeCents);
    }
    for (const extra of extraRows) {
      expenseByOrder.set(extra.workOrderId, (expenseByOrder.get(extra.workOrderId) ?? 0) + extra.priceCents);
    }
    const [head] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.role, "head"), eq(users.active, true)))
      .limit(1);
    const rows = invoiceRows.map((invoice) => {
      const order = orderByInvoice.get(invoice.id);
      const expensesCents = order ? expenseByOrder.get(order.id) ?? 0 : 0;
      const voided = ["voided", "refunded"].includes(invoice.status);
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
        commissionCents: commissionTotalCents(
          {
            totalCents: invoice.totalCents,
            salesName: invoice.salesName,
            supervisorName: invoice.supervisorName,
            team: invoice.team,
            discountRate: invoice.discountRate,
          },
          head?.name ?? null,
        ),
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
    const periodMap = new Map<string, { cashInCents: number; refundsOutCents: number }>();
    const addPeriod = (period: string, field: "cashInCents" | "refundsOutCents", amount: number) => {
      const row = periodMap.get(period) ?? { cashInCents: 0, refundsOutCents: 0 };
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
    const cashInCents = cashRows.reduce((sum, row) => sum + row.amountCents, 0);
    const refundsOutCents = refundRows.reduce((sum, row) => sum + row.amountCents, 0);
    return c.json({
      from: range.from,
      to: range.to,
      timezone: REPORT_TIMEZONE,
      summary: {
        cashInCents,
        refundsOutCents,
        netCashCents: cashInCents - refundsOutCents,
        paymentsCount: cashRows.length,
        refundsCount: refundRows.length,
        receiptsIssuedCents: receiptRows.reduce((sum, row) => sum + row.amountCents, 0),
      },
      byPeriod: [...periodMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([period, row]) => ({ period, ...row, netCashCents: row.cashInCents - row.refundsOutCents })),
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
  "/accounting",
  requireAuth,
  requireCapability("report.read"),
  async (c) => {
    const month = c.req.query("month") ?? new Date().toISOString().slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return c.json({ error: { code: "VALIDATION_ERROR", message: "月份格式不正確。" } }, 400);
    }
    const db = getDb();
    const [selectedYear, selectedMonth] = month.split("-").map(Number);
    const rangeStart = new Date(Date.UTC(selectedYear, selectedMonth - 6, 1)).toISOString().slice(0, 10);
    const rangeEnd = new Date(Date.UTC(selectedYear, selectedMonth, 1)).toISOString().slice(0, 10);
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
        status: invoices.status,
        createdAt: invoices.createdAt,
        customerName: customers.name,
      })
      .from(invoices)
      .innerJoin(customers, eq(invoices.customerId, customers.id))
      .where(sql`${invoices.createdAt} >= ${rangeStart}::date and ${invoices.createdAt} < ${rangeEnd}::date`);
    const refundRows = await db
      .select({
        invoiceId: cancellationCases.invoiceId,
        refundedCents: sql<number>`coalesce(sum(${cancellationCases.refundAmountCents}), 0)::int`,
      })
      .from(cancellationCases)
      .where(eq(cancellationCases.status, "completed"))
      .groupBy(cancellationCases.invoiceId);
    const refundByInvoice = new Map(refundRows.map((row) => [row.invoiceId, Number(row.refundedCents)]));
    const orderRows = await db
      .select({ id: workOrders.id, invoiceId: workOrders.invoiceId, number: workOrders.number, status: workOrders.status })
      .from(workOrders);
    const assignmentRows = await db
      .select({ workOrderId: workOrderAssignments.workOrderId, feeCents: workOrderAssignments.feeCents })
      .from(workOrderAssignments);
    const extraRows = await db
      .select({ workOrderId: workOrderExtraWorks.workOrderId, priceCents: workOrderExtraWorks.priceCents })
      .from(workOrderExtraWorks);
    const orderByInvoice = new Map(orderRows.map((order) => [order.invoiceId, order]));
    const expenseByOrder = new Map<string, number>();
    for (const assignment of assignmentRows) {
      expenseByOrder.set(assignment.workOrderId, (expenseByOrder.get(assignment.workOrderId) ?? 0) + assignment.feeCents);
    }
    for (const extra of extraRows) {
      expenseByOrder.set(extra.workOrderId, (expenseByOrder.get(extra.workOrderId) ?? 0) + extra.priceCents);
    }
    const categoryName = (categories: string[]) =>
      categories.includes("grant-80k") ? "8萬資助" : categories.includes("group-buy") ? "團購" : "自費";
    const [head] = await db
      .select({ name: users.name })
      .from(users)
      .where(and(eq(users.role, "head"), eq(users.active, true)))
      .limit(1);
    const jobs = monthInvoices
      .filter((invoice) => invoice.createdAt.toISOString().slice(0, 7) === month)
      .filter((invoice) => invoice.status !== "voided")
      .map((invoice) => {
        const order = orderByInvoice.get(invoice.id);
        const expensesCents = order ? expenseByOrder.get(order.id) ?? 0 : 0;
        const refundedCents = refundByInvoice.get(invoice.id) ?? 0;
        const netRevenueCents = netBilledCents(invoice.totalCents, refundedCents);
        const netCollectedJobCents = netCollectedCents(invoice.validPaidCents, refundedCents);
        const outstandingCents = refundedCents > 0 || invoice.status === "refunded"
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
        const salesCommissionCents = invoice.salesName ? Math.round(invoice.totalCents * rates.sales) : 0;
        const supervisorCommissionCents = invoice.supervisorName ? Math.round(invoice.totalCents * rates.supervisor) : 0;
        const headCommissionCents = rates.head > 0 && head?.name ? Math.round(invoice.totalCents * rates.head) : 0;
        const missingTeam = rates.missingTeam;
        const commissionCents = commissionTotalCents(
          {
            totalCents: invoice.totalCents,
            salesName: invoice.salesName,
            supervisorName: invoice.supervisorName,
            team: invoice.team,
            discountRate: invoice.discountRate,
          },
          head?.name ?? null,
        );
        return {
          invoiceId: invoice.id,
          invoiceNumber: invoice.number,
          orderNumber: order?.number ?? null,
          customerName: invoice.customerName,
          salesName: invoice.salesName ?? "—",
          category: categoryName(invoice.categories),
          createdAt: invoice.createdAt,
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
          salesCommissionCents,
          supervisorCommissionCents,
          headCommissionCents,
          missingTeam,
          completed: order?.status === "completed",
        };
      });
    const sum = (key: keyof (typeof jobs)[number]) => jobs.reduce((total, job) => total + Number(job[key] ?? 0), 0);
    const salesMap = new Map<string, { name: string; jobCount: number; revenueCents: number; collectedCents: number; salesCommissionCents: number; supervisorCommissionCents: number; headCommissionCents: number; commissionCents: number; missingTeamCount: number }>();
    for (const job of jobs) {
      const name = job.salesName?.trim() || "未指定 Sales";
      const row = salesMap.get(name) ?? { name, jobCount: 0, revenueCents: 0, collectedCents: 0, salesCommissionCents: 0, supervisorCommissionCents: 0, headCommissionCents: 0, commissionCents: 0, missingTeamCount: 0 };
      row.jobCount += 1;
      row.revenueCents += job.revenueCents;
      row.collectedCents += job.collectedCents;
      row.salesCommissionCents += job.salesCommissionCents;
      row.supervisorCommissionCents += job.supervisorCommissionCents;
      row.headCommissionCents += job.headCommissionCents;
      row.commissionCents += job.commissionCents;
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
    const dataQualityWarnings: string[] = [];
    if (jobs.some((job) => job.refundedCents > job.collectedCents)) {
      dataQualityWarnings.push("有退款金額高於已收金額的資料，淨收款已以 0 為下限。");
    }
    const trend = Array.from({ length: 6 }, (_, index) => {
      const [year, value] = month.split("-").map(Number);
      const date = new Date(Date.UTC(year, value - 1 - (5 - index), 1));
      const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
      const rows = monthInvoices.filter((invoice) => invoice.createdAt.toISOString().slice(0, 7) === key);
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
      timezone: "UTC",
      turnoverCents,
      refundedCents,
      netTurnoverCents,
      collectedCents,
      netCollectedCents: netCollectedTotalCents,
      outstandingCents,
      expensesCents,
      grossProfitCents: netTurnoverCents - expensesCents,
      commissionsCents,
      netProfitCents: netTurnoverCents - expensesCents - commissionsCents,
      dataQualityWarnings,
      jobCount: jobs.length,
      completedJobs: jobs.filter((job) => job.completed).length,
      jobs,
      sales,
      months: trend,
    });
  },
);

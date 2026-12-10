import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import postgres from "postgres";
import type { AppEnv } from "../../server/auth";
import { assertSafeTestDatabase } from "./safety";

const testDbUrl = process.env.TEST_DATABASE_URL;
const userId = "00000000-0000-4000-8000-000000000001";
const customerId = "00000000-0000-4000-8000-000000000002";
const invoiceId = "00000000-0000-4000-8000-000000000003";
const month = "2026-12";

vi.mock("../../server/auth", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    requireAuth: async (c: any, next: () => Promise<void>) => {
      c.set("user", {
        id: process.env.TEST_AUTH_USER_ID,
        email: "integration@example.com",
        name: "Integration Finance",
        role: "admin",
      });
      await next();
    },
  };
});

describe.skipIf(!testDbUrl)("expenses + commission payouts integration", () => {
  let sql: ReturnType<typeof postgres>;
  let app: Hono<AppEnv>;

  beforeAll(async () => {
    assertSafeTestDatabase(testDbUrl!);
    process.env.DATABASE_URL = testDbUrl;
    process.env.SUPABASE_URL = process.env.SUPABASE_URL ?? "http://localhost:54321";
    process.env.NODE_ENV = "test";
    process.env.TEST_AUTH_USER_ID = userId;

    execFileSync(resolve("node_modules/.bin/drizzle-kit"), ["migrate"], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: "pipe",
    });

    sql = postgres(testDbUrl!, { max: 2, prepare: false });
    await sql`truncate table commission_entries, commission_payouts, expenses, audit_logs, invoices, customers, users, number_sequences cascade`;
    await sql`
      insert into users (id, email, name, role, active)
      values (${userId}, 'integration@example.com', 'Integration Finance', 'admin', true)
    `;
    await sql`
      insert into customers (id, name, phone, created_by)
      values (${customerId}, 'Integration Customer', '90000000', ${userId})
    `;
    await sql`
      insert into invoices (
        id, number, customer_id, status, current_version, categories,
        sales_name, discount_rate, team, total_cents, valid_paid_cents, created_by, created_at, updated_at
      ) values (
        ${invoiceId}, 'INT-2026-12-001', ${customerId}, 'issued', 1, '[]'::jsonb,
        'Milo', '1', 'A', 100000, 100000, ${userId}, '2026-12-05T04:00:00Z', '2026-12-05T04:00:00Z'
      )
    `;

    const { expensesRoute } = await import("../../server/routes/expenses");
    const { commissionPayoutsRoute } = await import("../../server/routes/commissionPayouts");
    const { reportsRoute } = await import("../../server/routes/reports");
    const { invoicesRoute } = await import("../../server/routes/invoices");
    const { receiptsRoute } = await import("../../server/routes/receipts");
    app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("requestId", "integration-test");
      await next();
    });
    app.route("/expenses", expensesRoute);
    app.route("/commission-payouts", commissionPayoutsRoute);
    app.route("/reports", reportsRoute);
    app.route("/invoices", invoicesRoute);
    app.route("/receipts", receiptsRoute);
  }, 30_000);

  afterAll(async () => {
    if (!sql) return;
    await sql`truncate table commission_entries, commission_payouts, expenses, audit_logs, invoices, customers, users cascade`;
    await sql.end({ timeout: 2 });
  }, 30_000);

  it("validates, idempotently creates, and voids an expense", async () => {
    const invalid = await app.request("/expenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: "other", amountCents: 1000, paidAt: "2026-02-31", method: "transfer" }),
    });
    expect(invalid.status).toBe(400);

    const manualCommission = await app.request("/expenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: "commission", amountCents: 1000, paidAt: "2026-12-09", method: "transfer" }),
    });
    expect(manualCommission.status).toBe(400);

    const key = randomUUID();
    const payload = { category: "other", amountCents: 1234, paidAt: "2026-12-09", method: "transfer", reference: "INT-EXPENSE" };
    const create = await app.request("/expenses", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify(payload),
    });
    expect(create.status).toBe(201);
    const created = await create.json() as { id: string };
    const replay = await app.request("/expenses", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    expect((await replay.json() as { id: string }).id).toBe(created.id);

    const list = await app.request("/expenses?from=2026-12-01&to=2026-12-31");
    expect((await list.json() as { total: number }).total).toBe(1);

    const accounting = await app.request("/reports/accounting?month=2026-12");
    const accountingBody = await accounting.json() as {
      plBasis: string; overheadAccrualCents: number; netProfitCents: number; accrualNetProfitCents: number;
    };
    expect(accounting.status).toBe(200);
    expect(accountingBody.plBasis).toBe("accrual");
    expect(accountingBody.overheadAccrualCents).toBe(1234);
    expect(accountingBody.netProfitCents).toBe(accountingBody.accrualNetProfitCents);

    const voided = await app.request(`/expenses/${created.id}`, { method: "DELETE" });
    expect(voided.status).toBe(200);
    const after = await app.request("/expenses?from=2026-12-01&to=2026-12-31");
    expect((await after.json() as { total: number }).total).toBe(0);
  }, 30_000);

  it("returns role-qualified reversals in the commission report", async () => {
    await sql`
      insert into cancellation_cases (
        invoice_id, reason, status, refund_amount_cents, commission_reversals, created_by, completed_at, completed_by
      ) values (
        ${invoiceId}, 'integration reversal', 'completed', 8000,
        ${sql.json([{ actorName: "Milo", role: "sales", amountCents: 8000 }])},
        ${userId}, now(), ${userId}
      )
    `;
    const invoiceBasis = await app.request("/reports/commissions?month=2026-12&basis=invoice");
    expect(invoiceBasis.status).toBe(200);
    expect((await invoiceBasis.json() as { summary: { reversalCents: number } }).summary.reversalCents).toBe(8000);
    const collectedBasis = await app.request("/reports/commissions?month=2026-12&basis=collected");
    expect((await collectedBasis.json() as { summary: { reversalCents: number } }).summary.reversalCents).toBe(0);
    const accounting = await app.request("/reports/accounting?month=2026-12");
    const sales = (await accounting.json() as { sales: Array<{ name: string; salesCommissionCents: number; netCommissionCents: number }> }).sales;
    const milo = sales.find((row) => row.name === "Milo");
    expect(milo?.netCommissionCents).toBe((milo?.salesCommissionCents ?? 0) - 8000);
    await sql`
      update cancellation_cases
      set commission_reversals = ${sql.json([
        { actorName: "Milo", role: "sales", amountCents: 8000 },
        { actorName: "", amountCents: 1 },
      ])}
      where invoice_id = ${invoiceId}
    `;
    const warned = await app.request("/reports/accounting?month=2026-12");
    expect((await warned.json() as { skippedReversalCount: number }).skippedReversalCount).toBe(1);
    await sql`delete from cancellation_cases where invoice_id = ${invoiceId}`;
  }, 30_000);

  it("does not count non-commission expenses outside the accounting month", async () => {
    await sql`
      insert into expenses (category, amount_cents, paid_at, method, reference, created_by)
      values ('materials', 10000, '2026-01-15', 'transfer', 'JAN-MATERIALS', ${userId}),
             ('materials', 20000, '2026-02-15', 'transfer', 'FEB-MATERIALS', ${userId})
    `;
    const accounting = await app.request("/reports/accounting?month=2026-02");
    const accountingBody = await accounting.json() as { cashExpensesCents: number; overheadAccrualCents: number };
    expect(accountingBody.cashExpensesCents).toBe(20000);
    expect(accountingBody.overheadAccrualCents).toBe(20000);
    const cashflow = await app.request("/reports/cashflow?from=2026-02-01&to=2026-02-28");
    const cashflowBody = await cashflow.json() as { summary: { expensesOutCents: number }; byPeriod: Array<{ period: string }> };
    expect(cashflowBody.summary.expensesOutCents).toBe(20000);
    expect(cashflowBody.byPeriod.some((row) => row.period === "2026-01")).toBe(false);
    await sql`delete from expenses where paid_at in ('2026-01-15', '2026-02-15') and category = 'materials'`;
  }, 30_000);

  it("blocks a payout when a legacy reversal cannot be allocated", async () => {
    const blockedInvoice = "00000000-0000-4000-8000-000000000060";
    await sql`
      insert into invoices (id, number, customer_id, status, current_version, categories, sales_name, total_cents, valid_paid_cents, created_by, created_at, updated_at)
      values (${blockedInvoice}, 'INT-UNALLOCATED-2026-09', ${customerId}, 'issued', 1, '[]'::jsonb, 'Milo', 100000, 0, ${userId}, '2026-09-05T04:00:00Z', '2026-09-05T04:00:00Z')
    `;
    await sql`
      insert into cancellation_cases (invoice_id, reason, status, refund_amount_cents, commission_reversals, created_by, completed_at, completed_by)
      values (${blockedInvoice}, 'unknown beneficiary', 'completed', 5000, ${sql.json([{ actorName: "Unknown", amountCents: 5000 }])}, ${userId}, now(), ${userId})
    `;
    const response = await app.request("/commission-payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: "2026-09", basis: "invoice" }),
    });
    expect(response.status).toBe(422);
    expect((await response.json() as { error: { code: string } }).error.code).toBe("UNALLOCATED_REVERSAL");
    await sql`delete from cancellation_cases where invoice_id = ${blockedInvoice}`;
    await sql`delete from invoices where id = ${blockedInvoice}`;
  }, 30_000);

  it("approves an adjustment after a sales beneficiary change", async () => {
    const changedInvoice = "00000000-0000-4000-8000-000000000070";
    await sql`
      insert into invoices (id, number, customer_id, status, current_version, categories, sales_name, total_cents, valid_paid_cents, created_by, created_at, updated_at)
      values (${changedInvoice}, 'INT-BENEFICIARY-2026-10', ${customerId}, 'issued', 1, '[]'::jsonb, 'Milo', 100000, 0, ${userId}, '2026-10-05T04:00:00Z', '2026-10-05T04:00:00Z')
    `;
    const created = await app.request("/commission-payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: "2026-10", basis: "invoice" }),
    });
    expect(created.status).toBe(201);
    const payout = await created.json() as { id: string };
    const approvalResponse = await app.request(`/commission-payouts/${payout.id}/approve`, { method: "POST" });
    const approvalBody = await approvalResponse.clone().text();
    expect(approvalResponse.status, approvalBody).toBe(200);
    expect((await app.request(`/commission-payouts/${payout.id}/paid`, { method: "POST" })).status).toBe(200);
    await sql`update invoices set sales_name = 'Don', updated_at = now() where id = ${changedInvoice}`;
    const adjust = await app.request(`/commission-payouts/${payout.id}/adjust`, { method: "POST" });
    expect(adjust.status).toBe(201);
    const adjustment = await adjust.json() as { id: string };
    const approve = await app.request(`/commission-payouts/${adjustment.id}/approve`, { method: "POST" });
    if (approve.status !== 200) console.error("ADJUST_APPROVE_FAILED", approve.status, await approve.clone().text());
    expect(approve.status).toBe(200);
    await sql`delete from expenses where commission_payout_id in (${payout.id}, ${adjustment.id})`;
    await sql`delete from commission_entries where payout_id in (${payout.id}, ${adjustment.id})`;
    await sql`delete from commission_payouts where id in (${payout.id}, ${adjustment.id})`;
    await sql`delete from invoices where id = ${changedInvoice}`;
  }, 30_000);

  it("creates, pays, and negatively adjusts a commission payout", async () => {
    const create = await app.request("/commission-payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: month, basis: "invoice" }),
    });
    expect(create.status).toBe(201);
    const payout = await create.json() as { id: string; totalNetCents: number };
    expect(payout.totalNetCents).toBeGreaterThan(0);

    expect((await app.request(`/commission-payouts/${payout.id}/approve`, { method: "POST" })).status).toBe(200);
    expect((await app.request(`/commission-payouts/${payout.id}/paid`, { method: "POST" })).status).toBe(200);

    const paidExpense = await sql`
      select id, amount_cents from expenses where commission_payout_id = ${payout.id}
    `;
    expect(paidExpense[0]?.amount_cents).toBe(payout.totalNetCents);
    const protectedDelete = await app.request(`/expenses/${paidExpense[0]!.id}`, { method: "DELETE" });
    expect(protectedDelete.status).toBe(409);

    await sql`update invoices set total_cents = 50000, updated_at = now() where id = ${invoiceId}`;
    const adjust = await app.request(`/commission-payouts/${payout.id}/adjust`, { method: "POST" });
    expect(adjust.status).toBe(201);
    const adjustment = await adjust.json() as { id: string; totalNetCents: number };
    expect(adjustment.totalNetCents).toBeLessThan(0);

    expect((await app.request(`/commission-payouts/${adjustment.id}/approve`, { method: "POST" })).status).toBe(200);
    expect((await app.request(`/commission-payouts/${adjustment.id}/paid`, { method: "POST" })).status).toBe(200);

    const recovery = await sql`
      select amount_cents from expenses where commission_payout_id = ${adjustment.id}
    `;
    expect(recovery[0]?.amount_cents).toBe(adjustment.totalNetCents);

    await sql`update invoices set total_cents = 25000, updated_at = now() where id = ${invoiceId}`;
    const secondAdjust = await app.request(`/commission-payouts/${payout.id}/adjust`, { method: "POST" });
    expect(secondAdjust.status).toBe(201);
    const second = await secondAdjust.json() as { id: string; totalNetCents: number };
    expect(second.totalNetCents).toBe(-2000);
    const secondApproval = await app.request(`/commission-payouts/${second.id}/approve`, { method: "POST" });
    if (secondApproval.status !== 200) console.error("SECOND_APPROVE_FAILED", secondApproval.status, await secondApproval.clone().text());
    expect(secondApproval.status).toBe(200);
    expect((await app.request(`/commission-payouts/${second.id}/paid`, { method: "POST" })).status).toBe(200);
    const cumulativeExpenses = await sql`
      select coalesce(sum(amount_cents), 0)::bigint as total
      from expenses
      where commission_payout_id in (${payout.id}, ${adjustment.id}, ${second.id})
    `;
    expect(Number(cumulativeExpenses[0]?.total)).toBe(2000);
  }, 30_000);

  it("uses HKT month boundaries for accounting and commissions", async () => {
    const boundaryA = "00000000-0000-4000-8000-000000000030";
    const boundaryB = "00000000-0000-4000-8000-000000000031";
    await sql`
      insert into invoices (id, number, customer_id, status, current_version, categories, sales_name, supervisor_name, team, total_cents, valid_paid_cents, created_by, created_at, updated_at)
      values (${boundaryA}, 'HKT-BOUNDARY-A', ${customerId}, 'issued', 1, '[]'::jsonb, 'Milo', 'Don', 'A', 1000, 0, ${userId}, '2026-11-30T16:30:00Z', '2026-11-30T16:30:00Z'),
             (${boundaryB}, 'HKT-BOUNDARY-B', ${customerId}, 'issued', 1, '[]'::jsonb, 'Milo', 'Don', 'A', 1000, 0, ${userId}, '2026-12-31T16:30:00Z', '2026-12-31T16:30:00Z')
    `;
    const accounting = await app.request("/reports/accounting?month=2026-12");
    expect(accounting.status).toBe(200);
    const accountingBody = await accounting.json() as { timezone: string; plBasis: string; netProfitDeprecated: string; jobs: Array<{ invoiceNumber: string }> };
    expect(accountingBody.timezone).toBe("Asia/Hong_Kong");
    expect(accountingBody.plBasis).toBe("accrual");
    expect(accountingBody.netProfitDeprecated).toContain("accrualNetProfitCents");
    expect(accountingBody.jobs.some((job) => job.invoiceNumber === "HKT-BOUNDARY-A")).toBe(true);
    expect(accountingBody.jobs.some((job) => job.invoiceNumber === "HKT-BOUNDARY-B")).toBe(false);
    const commissions = await app.request("/reports/commissions?month=2026-12&basis=invoice");
    const commissionBody = await commissions.json() as { rows: Array<{ invoiceNumber: string }> };
    expect(commissionBody.rows.some((row) => row.invoiceNumber === "HKT-BOUNDARY-A")).toBe(true);
    expect(commissionBody.rows.some((row) => row.invoiceNumber === "HKT-BOUNDARY-B")).toBe(false);
    await sql`delete from invoices where id in (${boundaryA}, ${boundaryB})`;
  }, 30_000);

  it("uses the annual global D/H/T invoice sequence", async () => {
    const request = (salesName: string, supervisorName: string, phone: string) => app.request("/invoices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-12-09",
        salesName,
        supervisorName,
        categories: ["self-pay"],
        customer: { name: "Numbering Customer", phone },
        lines: [{ name: "Numbering test", quantity: 1, unit: "項", unitPriceCents: 1000 }],
      }),
    });
    const reserved = await app.request("/invoices/reserve", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "reservation-test-1" },
      body: JSON.stringify({ date: "2026-12-09", salesName: "Karen", supervisorName: "Don" }),
    });
    expect(reserved.status).toBe(201);
    const reservation = await reserved.json() as { id: string; number: string };
    expect(reservation.number).toBe("D4260001");
    const first = await app.request("/invoices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-12-09",
        salesName: "Karen",
        supervisorName: "Don",
        invoiceNumberReservationId: reservation.id,
        categories: ["self-pay"],
        customer: { name: "Numbering Customer", phone: "90000001" },
        lines: [{ name: "Numbering test", quantity: 1, unit: "項", unitPriceCents: 1000 }],
      }),
    });
    expect(first.status).toBe(201);
    expect((await first.json() as { number: string }).number).toBe("D4260001");
    const second = await request("Jason", "圖", "90000002");
    expect(second.status).toBe(201);
    expect((await second.json() as { number: string }).number).toBe("T01260002");
  }, 30_000);

  it("handles money aggregates above the 32-bit integer limit", async () => {
    const hugeInvoice = "00000000-0000-4000-8000-000000000010";
    const hugeVersionA = "00000000-0000-4000-8000-000000000011";
    const hugeVersionB = "00000000-0000-4000-8000-000000000012";
    const hugePaymentA = "00000000-0000-4000-8000-000000000013";
    const hugePaymentB = "00000000-0000-4000-8000-000000000014";
    const hugeInvoiceB = "00000000-0000-4000-8000-000000000015";
    await sql`
      insert into invoices (id, number, customer_id, status, current_version, categories, total_cents, valid_paid_cents, created_by, created_at, updated_at)
      values (${hugeInvoice}, 'INT-HUGE-A', ${customerId}, 'issued', 1, '[]'::jsonb, 1100000000, 1100000000, ${userId}, '2026-12-09T04:00:00Z', '2026-12-09T04:00:00Z'),
             (${hugeInvoiceB}, 'INT-HUGE-B', ${customerId}, 'issued', 1, '[]'::jsonb, 1100000000, 1100000000, ${userId}, '2026-12-09T04:00:00Z', '2026-12-09T04:00:00Z')
    `;
    await sql`
      insert into invoice_versions (id, invoice_id, version_no, reason, created_by)
      values (${hugeVersionA}, ${hugeInvoice}, 1, 'test', ${userId}), (${hugeVersionB}, ${hugeInvoiceB}, 1, 'test', ${userId})
    `;
    await sql`
      insert into payments (id, invoice_id, version_id, installment, amount_cents, method, custody, cleared, status, paid_at, created_by)
      values (${hugePaymentA}, ${hugeInvoice}, ${hugeVersionA}, 1, 1100000000, 'transfer', 'company', true, 'valid', '2026-12-09', ${userId}),
             (${hugePaymentB}, ${hugeInvoiceB}, ${hugeVersionB}, 1, 1100000000, 'transfer', 'company', true, 'valid', '2026-12-09', ${userId})
    `;
    await sql`
      insert into receipts (number, payment_id, amount_cents, issued_by)
      values ('RCPT-HUGE-A', ${hugePaymentA}, 1100000000, ${userId}), ('RCPT-HUGE-B', ${hugePaymentB}, 1100000000, ${userId})
    `;
    const summary = await app.request("/reports/summary");
    expect(summary.status).toBe(200);
    expect((await summary.json() as { totals: { billedCents: number } }).totals.billedCents).toBeGreaterThan(2_200_000_000);
    const receipts = await app.request("/receipts");
    expect(receipts.status).toBe(200);
    expect((await receipts.json() as { totalAmountCents: number }).totalAmountCents).toBe(2_200_000_000);
  }, 30_000);

  it("excludes unreconciled legacy manual commission expenses by default", async () => {
    const payoutId = "00000000-0000-4000-8000-000000000020";
    await sql`
      insert into commission_payouts (id, period, basis, status, total_commission_cents, total_reversal_cents, total_net_cents, created_by)
      values (${payoutId}, '2099-01', 'invoice', 'draft', 1000, 0, 1000, ${userId})
    `;
    await sql`
      insert into expenses (category, amount_cents, paid_at, method, reference, commission_payout_id, created_by)
      values ('commission', 1000, '2099-01-01', 'transfer', 'AUTO-COMMISSION', ${payoutId}, ${userId}),
             ('commission', 1000, '2099-01-01', 'transfer', 'LEGACY-COMMISSION', null, ${userId})
    `;
    const defaultExpenses = await app.request("/expenses?from=2099-01-01&to=2099-01-31");
    const defaultBody = await defaultExpenses.json() as { totalCents: number; excludedLegacyCommissionCents: number };
    expect(defaultBody.totalCents).toBe(1000);
    expect(defaultBody.excludedLegacyCommissionCents).toBe(1000);
    const included = await app.request("/expenses?from=2099-01-01&to=2099-01-31&includeLegacyCommission=true");
    const includedBody = await included.json() as { totalCents: number; excludedLegacyCommissionCents: number; legacyCommissionIncluded: boolean };
    expect(includedBody.totalCents).toBe(2000);
    expect(includedBody.excludedLegacyCommissionCents).toBe(0);
    expect(includedBody.legacyCommissionIncluded).toBe(true);
    const accounting = await app.request("/reports/accounting?month=2099-01");
    expect((await accounting.json() as { cashExpensesCents: number }).cashExpensesCents).toBe(1000);
    await sql`delete from expenses where paid_at = '2099-01-01' and category = 'commission'`;
    await sql`delete from commission_payouts where id = ${payoutId}`;
  }, 30_000);

  it("serializes concurrent paid requests for one payout", async () => {
    const concurrentInvoice = "00000000-0000-4000-8000-000000000040";
    await sql`
      insert into invoices (id, number, customer_id, status, current_version, categories, sales_name, supervisor_name, team, total_cents, valid_paid_cents, created_by, created_at, updated_at)
      values (${concurrentInvoice}, 'INT-CONCURRENT-2026-11', ${customerId}, 'issued', 1, '[]'::jsonb, 'Milo', 'Don', 'A', 100000, 0, ${userId}, '2026-11-05T04:00:00Z', '2026-11-05T04:00:00Z')
    `;
    const created = await app.request("/commission-payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: "2026-11", basis: "invoice" }),
    });
    expect(created.status).toBe(201);
    const payout = await created.json() as { id: string };
    expect((await app.request(`/commission-payouts/${payout.id}/approve`, { method: "POST" })).status).toBe(200);
    const responses = await Promise.all([
      app.request(`/commission-payouts/${payout.id}/paid`, { method: "POST" }),
      app.request(`/commission-payouts/${payout.id}/paid`, { method: "POST" }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const [expenseCount] = await sql`select count(*)::int as count from expenses where commission_payout_id = ${payout.id}`;
    expect(Number(expenseCount?.count)).toBe(1);
    await sql`delete from expenses where commission_payout_id = ${payout.id}`;
    await sql`delete from commission_entries where payout_id = ${payout.id}`;
    await sql`delete from commission_payouts where id = ${payout.id}`;
    await sql`delete from invoices where id = ${concurrentInvoice}`;
  }, 30_000);

  it("refuses migration preflight when duplicate active payouts exist", async () => {
    await sql`drop index if exists commission_payouts_active_period_basis_unique`;
    try {
      await sql`
        insert into commission_payouts (period, basis, status, total_commission_cents, total_reversal_cents, total_net_cents, created_by)
        values ('2099-04', 'invoice', 'draft', 1, 0, 1, ${userId}),
               ('2099-04', 'invoice', 'draft', 2, 0, 2, ${userId})
      `;
      expect(() => execFileSync(resolve("node_modules/.bin/tsx"), ["server/scripts/preflightCommissionPayouts.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: testDbUrl },
        stdio: "pipe",
      })).toThrow();
    } finally {
      await sql`delete from commission_payouts where period = '2099-04'`;
      await sql`create unique index if not exists commission_payouts_active_period_basis_unique on commission_payouts (period, basis) where status in ('draft','approved','paid') and adjustment_of_id is null`;
    }
  }, 30_000);

  it("reconciles a legacy commission expense without deleting it", async () => {
    const payoutId = "00000000-0000-4000-8000-000000000050";
    await sql`
      insert into commission_payouts (id, period, basis, status, total_commission_cents, total_reversal_cents, total_net_cents, created_by)
      values (${payoutId}, '2099-05', 'invoice', 'draft', 1000, 0, 1000, ${userId})
    `;
    await sql`
      insert into expenses (category, amount_cents, paid_at, method, reference, commission_payout_id, created_by)
      values ('commission', 1000, '2099-05-01', 'transfer', 'AUTO-RECONCILE', ${payoutId}, ${userId}),
             ('commission', 1000, '2099-05-01', 'transfer', 'LEGACY-RECONCILE', null, ${userId})
    `;
    execFileSync(resolve("node_modules/.bin/tsx"), ["server/scripts/reconcileLegacyCommissionExpenses.ts", "--apply"], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: "pipe",
    });
    const legacy = await sql`select voided_at, voided_by, void_reason from expenses where reference = 'LEGACY-RECONCILE'`;
    expect(legacy[0]?.voided_at).not.toBeNull();
    expect(legacy[0]?.voided_by).toBe(userId);
    expect(legacy[0]?.void_reason).toContain("Reconciled");
    const auto = await sql`select count(*)::int as count from expenses where reference = 'AUTO-RECONCILE'`;
    expect(Number(auto[0]?.count)).toBe(1);
    await sql`delete from expenses where paid_at = '2099-05-01' and category = 'commission'`;
    await sql`delete from commission_payouts where id = ${payoutId}`;
  }, 30_000);

  it("rejects approval after the invoice changed", async () => {
    const staleInvoiceId = "00000000-0000-4000-8000-000000000004";
    await sql`
      insert into invoices (
        id, number, customer_id, status, current_version, categories,
        sales_name, discount_rate, team, total_cents, valid_paid_cents, created_by, created_at, updated_at
      ) values (
        ${staleInvoiceId}, 'INT-2027-01-001', ${customerId}, 'issued', 1, '[]'::jsonb,
        'Milo', '1', 'A', 80000, 80000, ${userId}, '2027-01-05T04:00:00Z', '2027-01-05T04:00:00Z'
      )
    `;
    const create = await app.request("/commission-payouts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ period: "2027-01", basis: "invoice" }),
    });
    expect(create.status).toBe(201);
    const payout = await create.json() as { id: string };
    await sql`update invoices set total_cents = 70000, updated_at = now() where id = ${staleInvoiceId}`;
    const approve = await app.request(`/commission-payouts/${payout.id}/approve`, { method: "POST" });
    expect(approve.status).toBe(409);
    expect((await app.request(`/commission-payouts/${payout.id}/cancel`, { method: "POST" })).status).toBe(200);
  }, 30_000);
});

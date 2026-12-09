import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import postgres from "postgres";
import type { AppEnv } from "../../server/auth";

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
      values (${userId}, 'integration@example.com', 'Integration Finance', 'finance_supervisor', true)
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
    app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("requestId", "integration-test");
      await next();
    });
    app.route("/expenses", expensesRoute);
    app.route("/commission-payouts", commissionPayoutsRoute);
    app.route("/reports", reportsRoute);
    app.route("/invoices", invoicesRoute);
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

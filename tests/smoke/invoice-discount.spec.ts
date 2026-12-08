import { expect, test } from "@playwright/test";
import postgres from "postgres";

const baseURL = process.env.SMOKE_BASE_URL;
const databaseURL = process.env.SMOKE_DATABASE_URL;
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;
const allowProduction = process.env.SMOKE_ALLOW_PRODUCTION === "1";

test.skip(
  !baseURL || !databaseURL || !email || !password,
  "Set SMOKE_BASE_URL, SMOKE_DATABASE_URL, SMOKE_EMAIL and SMOKE_PASSWORD",
);
test.skip(
  Boolean(baseURL?.includes("helpful-chi.vercel.app")) && !allowProduction,
  "Refusing production smoke; use staging or set SMOKE_ALLOW_PRODUCTION=1",
);
test.skip(
  Boolean(databaseURL && /prod/i.test(databaseURL)) && !allowProduction,
  "SMOKE_DATABASE_URL looks like production",
);

const stamp = Date.now().toString().slice(-8);
const invoice = {
  date: new Date().toISOString().slice(0, 10),
  customer: { name: `SMOKE ${stamp}`, phone: `9${stamp}0`.slice(0, 8) },
  categories: ["group-buy"],
  discountCents: 10_000,
  lines: [{
    name: `SMOKE line ${stamp}`,
    quantity: 1,
    unit: "項",
    unitPriceCents: 100_000,
    manualAmountCents: 100_000,
    manualAmountReason: "自由項目",
    autoCreateService: true,
  }],
};

let sql: ReturnType<typeof postgres> | undefined;
let invoiceId = "";
let customerId = "";

test.afterAll(async () => {
  if (!sql || !invoiceId) return;
  const orders = await sql<{ id: string }[]>`select id from work_orders where invoice_id = ${invoiceId}`;
  for (const order of orders) {
    await sql`delete from work_order_assignments where work_order_id = ${order.id}`;
    await sql`delete from work_order_deductions where work_order_id = ${order.id}`;
    await sql`delete from work_order_extra_works where work_order_id = ${order.id}`;
    await sql`delete from work_orders where id = ${order.id}`;
  }
  await sql`delete from payments where invoice_id = ${invoiceId}`;
  await sql`delete from invoice_payment_plan where invoice_id = ${invoiceId}`;
  await sql`delete from invoice_lines where version_id in (select id from invoice_versions where invoice_id = ${invoiceId})`;
  await sql`delete from invoice_versions where invoice_id = ${invoiceId}`;
  await sql`delete from audit_logs where entity_id = ${invoiceId}`;
  await sql`delete from invoices where id = ${invoiceId}`;
  if (customerId) await sql`delete from customers where id = ${customerId}`;
  await sql`delete from services where name = ${invoice.lines[0].name}`;
  await sql.end({ timeout: 2 });
});

test("discount, payment, paid amendment and print preview", async ({ page, request }) => {
  sql = postgres(databaseURL!, { max: 1, prepare: false });
  const login = await request.post("/api/v1/auth/login", { data: { email, password } });
  expect(login.ok()).toBeTruthy();
  const auth = await login.json() as { access_token: string };
  const headers = { Authorization: `Bearer ${auth.access_token}`, "Content-Type": "application/json" };

  const createdResponse = await request.post("/api/v1/invoices", {
    headers: { ...headers, "Idempotency-Key": `smoke-${stamp}` },
    data: invoice,
  });
  expect(createdResponse.status()).toBe(201);
  const created = await createdResponse.json() as {
    id: string;
    totalCents: number;
    discountCents: number;
    customer: { id: string };
    paymentStatus: { installments: Array<{ amountCents: number }> };
    lines: Array<{ serviceId?: string; autoCreateService?: boolean }>;
  };
  invoiceId = created.id;
  customerId = created.customer.id;
  expect(created.totalCents).toBe(90_000);
  expect(created.discountCents).toBe(10_000);
  expect(created.paymentStatus.installments.map((row) => row.amountCents)).toEqual([45_000, 45_000]);
  expect(created.lines[0].serviceId).toBeTruthy();

  const payment = await request.post(`/api/v1/invoices/${invoiceId}/payments`, {
    headers,
    data: { installment: 1, amountCents: 90_000, method: "cash", paidAt: invoice.date, confirm: true },
  });
  expect(payment.status()).toBe(201);

  const amendedResponse = await request.post(`/api/v1/invoices/${invoiceId}/amendments`, {
    headers,
    data: {
      date: invoice.date,
      categories: invoice.categories,
      expectedVersion: 1,
      reason: "smoke amendment",
      discountCents: 10_000,
      customer: invoice.customer,
      lines: [{ ...invoice.lines[0], unitPriceCents: 120_000, manualAmountCents: 120_000 }],
    },
  });
  expect(amendedResponse.status()).toBe(201);
  const amended = await amendedResponse.json() as {
    totalCents: number;
    discountCents: number;
    lines: Array<{ serviceId?: string; autoCreateService?: boolean }>;
    paymentStatus: { installments: Array<{ amountCents: number; receivedCents: number }> };
  };
  expect(amended.totalCents).toBe(110_000);
  expect(amended.discountCents).toBe(10_000);
  expect(amended.lines[0].serviceId).toBeTruthy();
  expect(amended.lines[0].autoCreateService).toBe(true);
  expect(amended.paymentStatus.installments.reduce((sum, row) => sum + row.amountCents, 0)).toBe(110_000);

  await page.goto("/login");
  await page.getByLabel(/email|電郵/i).fill(email!);
  await page.getByLabel(/password|密碼/i).fill(password!);
  await page.getByRole("button", { name: /登入|login/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15_000 });
  await page.goto(`/documents/invoice/${invoiceId}`);
  await expect(page.getByText("總折扣")).toBeVisible();
  await expect(page.getByText("−HK$100.00")).toBeVisible();
  await expect(page.getByText("HK$1,100.00").first()).toBeVisible();
});

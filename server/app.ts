import { Hono } from "hono";
import { logger } from "hono/logger";
import type { AppEnv } from "./auth";
import { health } from "./routes/health";
import { me } from "./routes/me";
import { customersRoute } from "./routes/customers";
import { servicesRoute } from "./routes/services";
import { usersRoute } from "./routes/users";
import { featureFlagsRoute } from "./routes/featureFlags";
import { authRoute } from "./routes/auth";
import { invoicesRoute } from "./routes/invoices";
import { invoiceReleaseRoute } from "./routes/invoiceRelease";
import { invoiceDraftsRoute } from "./routes/invoiceDrafts";
import { paymentsRoute } from "./routes/payments";
import { workOrdersRoute } from "./routes/workOrders";
import { receiptsRoute } from "./routes/receipts";
import { staffRoute } from "./routes/staff";
import { financeRoute } from "./routes/finance";
import { photosRoute } from "./routes/photos";
import { municipalRoute } from "./routes/municipal";
import { notificationsRoute } from "./routes/notifications";
import { suppliersRoute } from "./routes/suppliers";
import { reportsRoute } from "./routes/reports";
import { apRoute } from "./routes/ap";
import { commissionPayoutsRoute } from "./routes/commissionPayouts";
import { expensesRoute } from "./routes/expenses";
import { contractorsRoute } from "./routes/contractors";
import { paymentProofsRoute } from "./routes/paymentProofs";
import { cancellationsRoute } from "./routes/cancellations";
import { auditRoute } from "./routes/audit";
import { systemRoute } from "./routes/system";
import { productStylesRoute } from "./routes/productStyles";
import { customWorkRoute } from "./routes/customWork";
import { serviceCategoriesRoute } from "./routes/services";

export const app = new Hono<AppEnv>().basePath("/api/v1");

app.use("*", logger());
app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  c.header("x-request-id", c.get("requestId"));
  await next();
});

app.route("/health", health);
app.route("/auth", authRoute);
app.route("/me", me);
app.route("/customers", customersRoute);
app.route("/services", servicesRoute);
app.route("/users", usersRoute);
app.route("/feature-flags", featureFlagsRoute);
app.route("/invoices", invoicesRoute);
app.route("/invoices", invoiceReleaseRoute);
app.route("/invoice-drafts", invoiceDraftsRoute);
app.route("/invoices", paymentsRoute);
app.route("/invoices", paymentProofsRoute);
app.route("/cancellation-cases", cancellationsRoute);
app.route("/audit-logs", auditRoute);
app.route("/system", systemRoute);
app.route("/product-styles", productStylesRoute);
app.route("/custom-work-requests", customWorkRoute);
app.route("/service-categories", serviceCategoriesRoute);
app.route("/work-orders", workOrdersRoute);
app.route("/work-orders", photosRoute);
app.route("/municipal-orders", municipalRoute);
app.route("/notifications", notificationsRoute);
app.route("/suppliers", suppliersRoute);
app.route("/reports", reportsRoute);
app.route("/ap-bills", apRoute);
app.route("/commission-payouts", commissionPayoutsRoute);
app.route("/expenses", expensesRoute);
app.route("/contractors", contractorsRoute);
app.route("/receipts", receiptsRoute);
app.route("/staff", staffRoute);
app.route("/payments", financeRoute);

app.notFound((c) =>
  c.json(
    {
      error: { code: "NOT_FOUND", message: "找不到 API endpoint。" },
      request_id: c.get("requestId"),
    },
    404,
  ),
);

app.onError((error, c) => {
  const code = (error as { code?: string }).code;
  if (code === "22P02") {
    return c.json(
      { error: { code: "INVALID_ID", message: "ID 格式不正確。" }, request_id: c.get("requestId") },
      400,
    );
  }
  if (code === "23503") {
    return c.json(
      { error: { code: "IN_USE", message: "此資料仍被其他記錄使用，不可刪除。" }, request_id: c.get("requestId") },
      409,
    );
  }
  if (code === "23505") {
    return c.json(
      { error: { code: "CONFLICT", message: "資料已存在或重複。" }, request_id: c.get("requestId") },
      409,
    );
  }
  console.error(error);
  return c.json(
    {
      error: { code: "INTERNAL_ERROR", message: "伺服器暫時無法處理請求。" },
      request_id: c.get("requestId"),
    },
    500,
  );
});

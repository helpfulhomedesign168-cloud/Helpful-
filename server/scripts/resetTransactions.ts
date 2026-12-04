import "dotenv/config";
import { writeFileSync } from "node:fs";
import postgres from "postgres";

const execute = process.argv.includes("--execute");
const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false });
try {
  const tables = [
    "customers", "invoices", "invoice_versions", "invoice_lines", "invoice_payment_plan",
    "payments", "receipts", "work_orders", "work_order_assignments", "work_order_deductions",
    "work_order_extra_works", "municipal_orders", "municipal_order_lines", "cancellation_cases",
    "custom_work_requests", "notifications", "audit_logs", "number_sequences", "files",
  ];
  const backup: Record<string, unknown> = {};
  for (const table of tables) backup[table] = await sql.unsafe(`select * from ${table}`);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = `/tmp/helpful-full-reset-${stamp}.json`;
  writeFileSync(backupPath, JSON.stringify(backup, null, 2));
  console.log("backup", backupPath, Object.fromEntries(Object.entries(backup).map(([k, v]) => [k, (v as unknown[]).length])));
  if (!execute) {
    console.log("dry-run: no changes");
  } else {
    await sql.begin(async (tx) => {
      await tx`delete from municipal_order_lines`;
      await tx`delete from municipal_orders`;
      await tx`delete from work_order_assignments`;
      await tx`delete from work_order_deductions`;
      await tx`delete from work_order_extra_works`;
      await tx`delete from work_orders`;
      await tx`delete from cancellation_cases`;
      await tx`delete from custom_work_requests`;
      await tx`delete from receipts`;
      await tx`delete from payments`;
      await tx`delete from invoice_payment_plan`;
      await tx`delete from invoice_lines`;
      await tx`delete from invoice_versions`;
      await tx`delete from invoices`;
      await tx`delete from customers`;
      await tx`delete from notifications`;
      await tx`delete from audit_logs`;
      await tx`delete from number_sequences`;
      await tx`delete from files where owner_type in ('invoice','work_order','cancellation_case')`;
    });
    console.log("transactional data deleted");
  }
} finally {
  await sql.end({ timeout: 2 });
}

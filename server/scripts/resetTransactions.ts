import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import postgres from "postgres";

const execute = process.argv.includes("--execute");
const allowProduction = process.argv.includes("--allow-production");
const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL!;
if (!connectionString) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required");
if (execute && !process.env.TEST_DATABASE_URL && !allowProduction) {
  throw new Error("Refusing --execute against DATABASE_URL; set TEST_DATABASE_URL or pass --allow-production");
}
const sql = postgres(connectionString, { max: 1, prepare: false });

async function deleteStorageKey(ownerType: string, storageKey: string) {
  const bucket = ownerType === "work_order" ? "work-order-photos" : "payment-proofs";
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return false;
  const res = await fetch(`${base}/storage/v1/object/${bucket}/${storageKey}`, {
    method: "DELETE",
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  return res.ok || res.status === 404;
}

try {
  const tables = [
    "customers", "invoices", "invoice_versions", "invoice_lines", "invoice_payment_plan",
    "payments", "receipts", "work_orders", "work_order_assignments", "work_order_deductions",
    "work_order_extra_works", "municipal_orders", "municipal_order_lines", "cancellation_cases",
    "custom_work_requests", "notifications", "number_sequences", "files",
  ];
  const backup: Record<string, unknown> = {};
  for (const table of tables) backup[table] = await sql.unsafe(`select * from ${table}`);
  const files = backup.files as Array<{ id: string; owner_type: string; storage_key: string }>;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  mkdirSync("backups", { recursive: true });
  const backupPath = `backups/helpful-full-reset-${stamp}.json`;
  writeFileSync(backupPath, JSON.stringify(backup, null, 2), { mode: 0o600 });
  console.log("backup", backupPath, Object.fromEntries(Object.entries(backup).map(([k, v]) => [k, (v as unknown[]).length])));
  console.log("storage objects to delete", files.filter((f) => ["invoice", "invoice_handwriting", "work_order", "cancellation_case"].includes(f.owner_type)).length);
  if (!execute) {
    console.log("dry-run: no changes");
  } else {
    const storageFiles = files.filter((f) => ["invoice", "invoice_handwriting", "work_order", "cancellation_case"].includes(f.owner_type));
    let storageDeleted = 0;
    for (const file of storageFiles) {
      if (!(await deleteStorageKey(file.owner_type, file.storage_key))) {
        throw new Error(`Storage cleanup failed for ${file.storage_key}; database was not changed`);
      }
      storageDeleted += 1;
    }
    console.log("storage deleted", storageDeleted);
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
      // Audit logs are retained for the 7-year retention policy.
      await tx`delete from number_sequences`;
      await tx`delete from files where owner_type in ('invoice','invoice_handwriting','work_order','cancellation_case')`;
    });
    console.log("transactional data deleted");
  }
} finally {
  await sql.end({ timeout: 2 });
}

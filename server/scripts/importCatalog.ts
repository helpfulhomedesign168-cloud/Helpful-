import "dotenv/config";
import { readFileSync } from "node:fs";
import postgres from "postgres";

type Row = {
  category: string;
  code: string;
  name: string;
  unit: string;
  price_cents: string;
  measure: string;
  min_qty: string;
  min_amount: string;
  condition: string;
  calculation: string;
  notes: string;
  requires_any_codes: string;
  requires_label: string;
};

class RollbackDryRun extends Error {}

const file = process.argv.find((arg) => arg.startsWith("--file="))?.slice(7)
  ?? "docs/工程天書_import_mapping_2026-12-03.json";
const execute = process.argv.includes("--execute");
const replace = process.argv.includes("--replace");
const allowProduction = process.argv.includes("--allow-production");
const rows = JSON.parse(readFileSync(file, "utf8")) as Row[];
const measures = new Set(["area", "length", "quantity", "fixed"]);

if (rows.length === 0) throw new Error("mapping is empty");
const codes = new Set<string>();
for (const row of rows) {
  if (!row.code || codes.has(row.code)) throw new Error(`duplicate code: ${row.code}`);
  codes.add(row.code);
  if (!measures.has(row.measure)) throw new Error(`invalid measure: ${row.code}`);
  if (!Number.isInteger(Number(row.price_cents)) || Number(row.price_cents) < 0) {
    throw new Error(`invalid price: ${row.code}`);
  }
}
for (const row of rows) {
  for (const code of row.requires_any_codes.split("|").filter(Boolean)) {
    if (!codes.has(code)) throw new Error(`missing prerequisite code ${code} for ${row.code}`);
  }
}

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("TEST_DATABASE_URL or DATABASE_URL is required");
if (!process.env.TEST_DATABASE_URL && execute && !allowProduction) {
  throw new Error("refusing --execute against DATABASE_URL; set TEST_DATABASE_URL or --allow-production");
}
const sql = postgres(connectionString, { max: 1, prepare: false });
try {
  await sql.begin(async (tx) => {
    if (replace) {
      const [refs] = await tx`
        select
          (select count(*) from invoice_lines where service_id is not null)::int as invoice_refs,
          (select count(*) from custom_work_requests where catalog_service_id is not null)::int as custom_refs
      `;
      if (Number(refs.invoice_refs) > 0 || Number(refs.custom_refs) > 0) {
        throw new Error(`cannot replace: services referenced (invoice=${refs.invoice_refs}, custom=${refs.custom_refs})`);
      }
      await tx`delete from services`;
      await tx`delete from service_categories`;
    }

    const categories = [...new Set(rows.map((row) => row.category))];
    for (const [index, category] of categories.entries()) {
      await tx`insert into service_categories (name, sort_order) values (${category}, ${index + 1})
        on conflict (name) do update set sort_order = excluded.sort_order`;
    }
    const categoryCounts = new Map<string, number>();

    const idByCode = new Map<string, string>();
    for (const row of rows) {
      const minQty = Number(row.min_qty) || 0;
      const minAmount = Number(row.min_amount) || 0;
      const [inserted] = await tx`
        insert into services (code, name, category, unit, price_cents, sort_order, measure, cost_mode, published, metadata)
        values (
          ${row.code}, ${row.name}, ${row.category}, ${row.unit}, ${Number(row.price_cents)}, ${(categoryCounts.get(row.category) ?? 0) + 1}, ${row.measure},
          'ratio', true,
          ${tx.json({
            id: row.code,
            code: row.code,
            name: row.name,
            category: row.category,
            unit: row.unit,
            price: Number(row.price_cents) / 100,
            measure: row.measure,
            details: row.notes,
            notes: row.notes,
            condition: row.condition,
            calculation: row.calculation,
            scope: "",
            minQty,
            minAmount,
            increment: row.measure === "area" || row.measure === "length" ? 0.5 : row.measure === "quantity" ? 1 : 0,
            minScope: row.measure === "area" || row.measure === "length" ? "service" : "line",
            costMode: "ratio",
            execution: "contractor",
            options: [],
            allowPending: false,
            needsProductStyle: false,
            linkedServiceIds: [],
            requiresAnyServiceIds: [],
            requiresLabel: row.requires_label || "",
            sourceSheet: "工程天書 261119",
          })}
        )
        returning id
      `;
      categoryCounts.set(row.category, (categoryCounts.get(row.category) ?? 0) + 1);
      idByCode.set(row.code, inserted.id);
    }

    for (const row of rows) {
      const ids = row.requires_any_codes.split("|").filter(Boolean).map((code) => idByCode.get(code)!);
      if (!ids.length) continue;
      const serviceId = idByCode.get(row.code)!;
      const [current] = await tx`select metadata from services where id = ${serviceId}`;
      await tx`
        update services set metadata = ${tx.json({ ...(current.metadata ?? {}), requiresAnyServiceIds: ids })}
        where id = ${serviceId}
      `;
    }

    const [counts] = await tx`
      select
        (select count(*) from services)::int as services,
        (select count(*) from services where jsonb_array_length(coalesce(metadata->'requiresAnyServiceIds', '[]'::jsonb)) > 0)::int as prerequisites
    `;
    console.log(JSON.stringify({ file, rows: rows.length, execute, replace, counts }, null, 2));
    if (!execute) throw new RollbackDryRun();
  });
} catch (error) {
  if (!(error instanceof RollbackDryRun)) throw error;
  console.log("dry-run rolled back; no catalog changes persisted");
} finally {
  await sql.end({ timeout: 2 });
}

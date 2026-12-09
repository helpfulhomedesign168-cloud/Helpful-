import { sql } from "drizzle-orm";
import { numberSequences } from "./db/schema";

const SALES_CODES: Record<string, string> = {
  "文文": "1",
  "文文b mm": "1",
  "桐": "3",
  "karen": "4",
  "nicole": "5",
  "nicolelam": "5",
  "nicole lam": "5",
  "珊": "6",
  "飛": "8",
  "紅": "9",
  "jason": "01",
  "lo": "02",
  "elsa": "03",
  "milo": "04",
};

const SUPERVISOR_TEAMS: Record<string, "D" | "H" | "T"> = {
  don: "D",
  "雄": "H",
  "圖": "T",
};

export class InvoiceNumberingError extends Error {
  code = "INVOICE_NUMBERING_ERROR";
}

export function invoiceNumberPrefix(salesName?: string | null, supervisorName?: string | null) {
  const sales = salesName?.trim().toLowerCase() ?? "";
  const supervisor = supervisorName?.trim().toLowerCase() ?? "";
  const salesCode = SALES_CODES[sales];
  const team = SUPERVISOR_TEAMS[supervisor];
  if (!salesCode) {
    throw new InvoiceNumberingError(`未能識別 Sales「${salesName ?? ""}」的發票編號。`);
  }
  if (!team) {
    throw new InvoiceNumberingError(`未能識別 Sales 主管「${supervisorName ?? ""}」的 Team。`);
  }
  return `${team}${salesCode}`;
}

export function formatInvoiceNumber(prefix: string, date: string, allocated: number) {
  const year = date.slice(2, 4);
  return `${prefix}${year}${String(allocated).padStart(4, "0")}`;
}

export async function allocateInvoiceNumber(
  tx: any,
  input: { date: string; prefix: string },
) {
  const year = input.date.slice(2, 4);
  // One annual sequence across all team/sales prefixes.
  const [sequence] = await tx
    .insert(numberSequences)
    .values({ key: "invoice:numbering:v2", period: year, nextValue: 2 })
    .onConflictDoUpdate({
      target: [numberSequences.key, numberSequences.period],
      set: { nextValue: sql`${numberSequences.nextValue} + 1` },
    })
    .returning({ nextValue: numberSequences.nextValue });
  const allocated = Number(sequence.nextValue) - 1;
  return formatInvoiceNumber(input.prefix, input.date, allocated);
}

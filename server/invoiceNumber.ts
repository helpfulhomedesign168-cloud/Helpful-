import { sql } from "drizzle-orm";
import { invoiceNumberReservations, numberSequences } from "./db/schema";

import { InvoiceNumberingError, formatInvoiceNumber, invoiceNumberPrefix } from "../shared/invoiceNumber";
export { InvoiceNumberingError, formatInvoiceNumber, invoiceNumberPrefix } from "../shared/invoiceNumber";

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


export async function reserveInvoiceNumber(
  tx: any,
  input: {
    date: string;
    salesName?: string | null;
    supervisorName?: string | null;
    createdBy: string;
    idempotencyKey?: string | null;
  },
) {
  const prefix = invoiceNumberPrefix(input.salesName, input.supervisorName);
  const year = input.date.slice(2, 4);
  if (input.idempotencyKey) {
    const [existing] = await tx
      .select()
      .from(invoiceNumberReservations)
      .where(sql`${invoiceNumberReservations.idempotencyKey} = ${input.idempotencyKey}`)
      .limit(1);
    if (existing) {
      if (existing.invoiceDate !== input.date || (existing.salesName ?? "") !== (input.salesName ?? "") || (existing.supervisorName ?? "") !== (input.supervisorName ?? "")) {
        throw new InvoiceNumberingError("此預留號碼與目前的發票資料不一致。");
      }
      return existing;
    }
  }
  const [sequence] = await tx
    .insert(numberSequences)
    .values({ key: "invoice:numbering:v2", period: year, nextValue: 2 })
    .onConflictDoUpdate({
      target: [numberSequences.key, numberSequences.period],
      set: { nextValue: sql`${numberSequences.nextValue} + 1` },
    })
    .returning({ nextValue: numberSequences.nextValue });
  const allocated = Number(sequence.nextValue) - 1;
  const number = formatInvoiceNumber(prefix, input.date, allocated);
  const [created] = await tx
    .insert(invoiceNumberReservations)
    .values({
      number,
      prefix,
      year,
      sequence: allocated,
      invoiceDate: input.date,
      salesName: input.salesName ?? null,
      supervisorName: input.supervisorName ?? null,
      createdBy: input.createdBy,
      idempotencyKey: input.idempotencyKey ?? null,
    })
    .returning();
  return created;
}

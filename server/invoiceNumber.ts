import { sql } from "drizzle-orm";
import { numberSequences } from "./db/schema";

import { formatInvoiceNumber, invoiceNumberPrefix } from "../shared/invoiceNumber";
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

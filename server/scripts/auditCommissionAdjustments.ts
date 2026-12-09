import "dotenv/config";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "../db/client";
import { commissionEntries, commissionPayouts } from "../db/schema";
import { commissionRowsForMonth } from "../commissionLedger";

const db = getDb();
const parents = await db
  .select({ id: commissionPayouts.id, period: commissionPayouts.period, basis: commissionPayouts.basis })
  .from(commissionPayouts)
  .where(and(eq(commissionPayouts.status, "paid"), isNull(commissionPayouts.adjustmentOfId)));

// Drizzle's nullable column comparison is clearer via SQL predicate above in route code;
// this script keeps the scan read-only and does not mutate finance data.
for (const parent of parents) {
  const adjustments = await db
    .select({ id: commissionPayouts.id })
    .from(commissionPayouts)
    .where(and(
      eq(commissionPayouts.adjustmentOfId, parent.id),
      eq(commissionPayouts.status, "paid"),
    ));
  const payoutIds = [parent.id, ...adjustments.map((row) => row.id)];
  const entries = await db.select().from(commissionEntries).where(inArray(commissionEntries.payoutId, payoutIds));
  const actual = entries.reduce((sum, row) => sum + row.netCommissionCents, 0);
  if (!entries.length) continue;
  const current = (await commissionRowsForMonth(db, parent.period, parent.basis as "invoice" | "collected")).rows
    .reduce((sum, row) => sum + row.netCommissionCents, 0);
  if (actual !== current) {
    console.log({ period: parent.period, basis: parent.basis, parentPayoutId: parent.id, expected: current, actual });
  }
}

process.exit(0);

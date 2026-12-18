export type CustomPlanRow = { label: string; amount: string };

export function distributeCustomPlan(rows: CustomPlanRow[], totalCents: number, splitTrailing = true) {
  if (!rows.length) return rows;
  const firstCents = Math.max(0, Math.round((Number(rows[0].amount) || 0) * 100));
  const trailing = rows.length - 1;
  if (!rows[0].amount || trailing <= 0) {
    return rows.map((row, index) => index === 0 ? row : { ...row, amount: "" });
  }
  if (!splitTrailing) return rows;
  const remaining = Math.max(0, totalCents - firstCents);
  const base = Math.floor(remaining / trailing);
  return rows.map((row, index) => {
    if (index === 0) return row;
    const cents = index === trailing ? remaining - base * (trailing - 1) : base;
    return { ...row, amount: (cents / 100).toFixed(2) };
  });
}

export function isTailRow(row: { label: string }) {
  return row.label.includes("尾數");
}

export function keepTailLast<T extends { label: string }>(rows: T[]): T[] {
  const tailIndex = rows.findIndex(isTailRow);
  if (tailIndex < 0 || tailIndex === rows.length - 1) return rows;
  const tail = rows[tailIndex];
  return [...rows.filter((_, index) => index !== tailIndex), tail];
}

export function appendPaymentPlanRow<T extends { label: string }>(rows: T[], row: T): T[] {
  const ordered = keepTailLast(rows);
  if (ordered.some(isTailRow)) {
    return [...ordered.slice(0, -1), row, ordered[ordered.length - 1]];
  }
  return [...ordered, row];
}

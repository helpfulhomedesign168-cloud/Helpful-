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

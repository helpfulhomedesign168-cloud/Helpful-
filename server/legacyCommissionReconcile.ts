export type LegacyCommissionRow = {
  id: string;
  amountCents: number;
  paidAt: string;
  reference: string | null;
};

export type AutoCommissionRow = {
  id: string;
  amountCents: number;
  paidAt: string;
  reference: string | null;
  commissionPayoutId: string;
};

export type LegacyMatch = {
  legacy: LegacyCommissionRow;
  auto: AutoCommissionRow | null;
};

export function matchLegacyCommissionExpenses(
  legacyRows: LegacyCommissionRow[],
  autoRows: AutoCommissionRow[],
) {
  return legacyRows.map((legacy) => {
    const month = legacy.paidAt.slice(0, 7);
    const candidates = autoRows.filter((auto) => auto.amountCents === legacy.amountCents && auto.paidAt.slice(0, 7) === month);
    return { legacy, auto: candidates.length === 1 ? candidates[0] : null };
  });
}

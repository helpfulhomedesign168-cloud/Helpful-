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
  ambiguous: boolean;
};

export function matchLegacyCommissionExpenses(
  legacyRows: LegacyCommissionRow[],
  autoRows: AutoCommissionRow[],
) {
  const matches = legacyRows.map((legacy) => {
    const month = legacy.paidAt.slice(0, 7);
    const candidates = autoRows.filter((auto) => auto.amountCents === legacy.amountCents && auto.paidAt.slice(0, 7) === month);
    return { legacy, auto: candidates.length === 1 ? candidates[0] : null, ambiguous: candidates.length > 1 };
  });
  const autoCounts = new Map<string, number>();
  for (const match of matches) {
    if (!match.auto) continue;
    autoCounts.set(match.auto.id, (autoCounts.get(match.auto.id) ?? 0) + 1);
  }
  return matches.map((match) => match.auto && (autoCounts.get(match.auto.id) ?? 0) > 1
    ? { ...match, auto: null, ambiguous: true }
    : match);
}

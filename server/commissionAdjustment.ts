export type AdjustmentCurrentRow = {
  invoiceId: string;
  beneficiaryName: string;
  role: string;
  rate: number;
  baseCents: number;
  commissionCents: number;
  reversalCents: number;
  netCommissionCents: number;
};

export type AdjustmentParentRow = {
  invoiceId: string;
  beneficiaryName: string;
  role: string;
  rate: string | number;
  baseCents: number;
  commissionCents: number;
  reversalCents: number;
  netCommissionCents: number;
};

export type AdjustmentRow = {
  invoiceId: string;
  beneficiaryName: string;
  role: string;
  rate: number;
  baseCents: number;
  commissionCents: number;
  reversalCents: number;
  netCommissionCents: number;
};

export function buildCommissionAdjustmentRows(
  parentRows: AdjustmentParentRow[],
  currentRows: AdjustmentCurrentRow[],
): AdjustmentRow[] {
  const key = (row: { invoiceId: string; beneficiaryName: string; role: string }) =>
    `${row.invoiceId}|${row.beneficiaryName.trim()}|${row.role}`;
  const parent = new Map(parentRows.map((row) => [key(row), row]));
  const current = new Map(currentRows.map((row) => [key(row), row]));
  const keys = new Set([...parent.keys(), ...current.keys()]);
  return [...keys]
    .map((rowKey) => {
      const before = parent.get(rowKey);
      const after = current.get(rowKey);
      const commissionCents = (after?.commissionCents ?? 0) - (before?.commissionCents ?? 0);
      const reversalCents = (after?.reversalCents ?? 0) - (before?.reversalCents ?? 0);
      const netCommissionCents = (after?.netCommissionCents ?? 0) - (before?.netCommissionCents ?? 0);
      return {
        invoiceId: after?.invoiceId ?? before!.invoiceId,
        beneficiaryName: after?.beneficiaryName ?? before!.beneficiaryName,
        role: after?.role ?? before!.role,
        rate: after?.rate ?? Number(before!.rate),
        baseCents: (after?.baseCents ?? 0) - (before?.baseCents ?? 0),
        commissionCents,
        reversalCents,
        netCommissionCents,
      };
    })
    .filter((row) => row.commissionCents !== 0 || row.reversalCents !== 0 || row.netCommissionCents !== 0);
}


export function mergeAdjustmentBaseline(
  parentRows: AdjustmentParentRow[],
  priorAdjustmentRows: AdjustmentParentRow[],
): AdjustmentParentRow[] {
  const key = (row: { invoiceId: string; beneficiaryName: string; role: string }) =>
    `${row.invoiceId}|${row.beneficiaryName.trim()}|${row.role}`;
  const merged = new Map<string, AdjustmentParentRow>();
  for (const row of [...parentRows, ...priorAdjustmentRows]) {
    const rowKey = key(row);
    const existing = merged.get(rowKey);
    if (!existing) {
      merged.set(rowKey, { ...row, rate: Number(row.rate) });
      continue;
    }
    existing.baseCents += row.baseCents;
    existing.commissionCents += row.commissionCents;
    existing.reversalCents += row.reversalCents;
    existing.netCommissionCents += row.netCommissionCents;
  }
  return [...merged.values()];
}

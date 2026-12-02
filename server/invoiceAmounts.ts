export type LineAmountInput = {
  quantity: number;
  unitPriceCents: number;
  amountCents?: number;
  amountOverrideReason?: string;
};

export function canOverrideLineAmount(role: string) {
  return role === "admin" || role === "finance_supervisor";
}

export function normalizeLineAmounts<T extends LineAmountInput>(lines: T[], role: string) {
  return lines.map((line) => {
    const computed = Math.round(line.quantity * line.unitPriceCents);
    const requested = line.amountCents;
    const override =
      requested !== undefined &&
      requested !== computed &&
      canOverrideLineAmount(role) &&
      Boolean(line.amountOverrideReason?.trim());
    return {
      ...line,
      amountCents: override ? requested : computed,
      _overrideApplied: override,
      _computedAmountCents: computed,
      _requestedAmountCents: requested ?? null,
    };
  });
}

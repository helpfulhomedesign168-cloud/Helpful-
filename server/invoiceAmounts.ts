export type LineAmountInput = {
  quantity: number;
  unitPriceCents: number;
  manualAmountCents?: number;
  manualAmountReason?: string;
  amountCents?: number;
  amountOverrideReason?: string;
  variationKind?: "deduction";
};

export class LinePriceError extends Error {
  constructor(public code: "PRICE_ADJUST_FORBIDDEN" | "PRICE_ADJUST_REASON_REQUIRED" | "INVALID_TOTAL") {
    super(code);
  }
}

export function canManuallyPriceLine(role: string) {
  return role === "invoice_clerk" || role === "admin";
}

export function normalizeLineAmounts<T extends LineAmountInput>(lines: T[], role: string) {
  return lines.map((line) => {
    const computed = Math.round(line.quantity * line.unitPriceCents);
    if (computed < 0 && line.variationKind !== "deduction") throw new LinePriceError("INVALID_TOTAL");
    if (line.manualAmountCents === undefined) {
      return {
        ...line,
        amountCents: computed,
        _priceAdjustmentCents: 0,
        _computedAmountCents: computed,
        _manualReason: null as string | null,
      };
    }
    if (!canManuallyPriceLine(role)) throw new LinePriceError("PRICE_ADJUST_FORBIDDEN");
    if (!line.manualAmountReason?.trim()) throw new LinePriceError("PRICE_ADJUST_REASON_REQUIRED");
    if (line.manualAmountCents < 0) throw new LinePriceError("INVALID_TOTAL");
    if (line.manualAmountCents === 0 && line.manualAmountReason.trim() !== "免費") throw new LinePriceError("INVALID_TOTAL");
    return {
      ...line,
      amountCents: line.manualAmountCents,
      _priceAdjustmentCents: line.manualAmountCents - computed,
      _computedAmountCents: computed,
      _manualReason: line.manualAmountReason.trim(),
    };
  });
}

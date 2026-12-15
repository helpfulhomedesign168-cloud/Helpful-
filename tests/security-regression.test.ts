import { describe, expect, it } from "vitest";
import { normalizeLineAmounts } from "../server/invoiceAmounts";
import { needsAdditionalInvoice } from "../server/customWorkDecision";
import { normalizeCommissionReversals } from "../server/commission";

describe("invoice line authority", () => {
  const line = {
    quantity: 1,
    unitPriceCents: 100_000,
    manualAmountCents: 90_000,
    manualAmountReason: "Sale報唔啱價",
  };

  it("accepts an invoice clerk manual line price with a reason", () => {
    const [normalized] = normalizeLineAmounts([line], "invoice_clerk");
    expect(normalized.amountCents).toBe(90_000);
    expect(normalized._priceAdjustmentCents).toBe(-10_000);
    expect(normalized._manualReason).toBe("Sale報唔啱價");
  });

  it("accepts an admin manual line price", () => {
    const [normalized] = normalizeLineAmounts([line], "admin");
    expect(normalized.amountCents).toBe(90_000);
    expect(normalized._priceAdjustmentCents).toBe(-10_000);
  });

  it("rejects manual pricing for other roles", () => {
    expect(() => normalizeLineAmounts([line], "finance_supervisor")).toThrow();
  });

  it("accepts a zero-price line only with the 免費 reason", () => {
    const [normalized] = normalizeLineAmounts(
      [{ quantity: 1, unitPriceCents: 100_000, manualAmountCents: 0, manualAmountReason: "免費" }],
      "invoice_clerk",
    );
    expect(normalized.amountCents).toBe(0);
    expect(normalized._priceAdjustmentCents).toBe(-100_000);
    expect(() => normalizeLineAmounts(
      [{ quantity: 1, unitPriceCents: 100_000, manualAmountCents: 0, manualAmountReason: "其他" }],
      "invoice_clerk",
    )).toThrow();
  });

  it("does not record a no-op line adjustment", () => {
    const [normalized] = normalizeLineAmounts(
      [{ quantity: 1, unitPriceCents: 100_000, manualAmountCents: 100_000, manualAmountReason: "no-op" }],
      "admin",
    );
    expect(normalized.amountCents).toBe(100_000);
    expect(normalized._priceAdjustmentCents).toBe(0);
  });
});

describe("custom work additional invoice decision", () => {
  it("uses an additional invoice after payments or completion", () => {
    expect(needsAdditionalInvoice("issued", true)).toBe(true);
    expect(needsAdditionalInvoice("completed", false)).toBe(true);
    expect(needsAdditionalInvoice("issued", false)).toBe(false);
  });
});

describe("legacy commission reversal normalizer", () => {
  it("derives integer cents from legacy dollars", () => {
    expect(normalizeCommissionReversals([{ actorName: "Sales", amount: 123.45 }])).toEqual([
      { actorName: "Sales", amount: 123.45, amountCents: 12345 },
    ]);
  });

  it("returns an empty list for malformed legacy JSON", () => {
    expect(normalizeCommissionReversals({ amount: 1 })).toEqual([]);
    expect(normalizeCommissionReversals([null, { amountCents: 5 }])).toEqual([{ amountCents: 5 }]);
  });

  it("keeps integer cents unchanged", () => {
    expect(normalizeCommissionReversals([{ actorName: "Sales", amountCents: 12345 }])).toEqual([
      { actorName: "Sales", amountCents: 12345 },
    ]);
  });
});

import { canSelectService } from "../src/domain/serviceAvailability";

describe("service prerequisite gating", () => {
  it("locks a linked item until one prerequisite is selected", () => {
    const item = { requiresAnyServiceIds: ["cabinet-a", "cabinet-b"] };
    expect(canSelectService(item, [])).toBe(false);
    expect(canSelectService(item, ["cabinet-b"])).toBe(true);
    expect(canSelectService(item, ["unrelated"])).toBe(false);
  });

  it("allows items without prerequisites", () => {
    expect(canSelectService({}, [])).toBe(true);
  });
});

import { resolvePaymentPlan } from "../server/routes/invoices";

describe("payment plan allocation", () => {
  it("keeps every installment non-negative for tiny totals", () => {
    const plan = resolvePaymentPlan(
      ["self-pay"],
      5,
      Array.from({ length: 10 }, (_, index) => ({
        label: `x${index + 1}`,
        percentage: 10,
      })),
    );
    expect(plan.every((row) => row.amountCents >= 0)).toBe(true);
    expect(plan.reduce((sum, row) => sum + row.amountCents, 0)).toBe(5);
  });

  it("preserves exact custom amounts", () => {
    const plan = resolvePaymentPlan(["group-buy"], 1000, [
      { label: "A", amountCents: 333 },
      { label: "B", amountCents: 333 },
      { label: "C", amountCents: 334 },
    ]);
    expect(plan.map((row) => row.amountCents)).toEqual([333, 333, 334]);
  });
});

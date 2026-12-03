import { describe, expect, it } from "vitest";
import { normalizeLineAmounts } from "../server/invoiceAmounts";
import { needsAdditionalInvoice } from "../server/customWorkDecision";
import { normalizeCommissionReversals } from "../server/commission";

describe("invoice line authority", () => {
  const line = {
    quantity: 1,
    unitPriceCents: 100_000,
    amountCents: 90_000,
    amountOverrideReason: "discount",
  };

  it("ignores client override for invoice clerk", () => {
    const [normalized] = normalizeLineAmounts([line], "invoice_clerk");
    expect(normalized.amountCents).toBe(100_000);
    expect(normalized._overrideApplied).toBe(false);
  });

  it("accepts an admin override with a reason", () => {
    const [normalized] = normalizeLineAmounts([line], "admin");
    expect(normalized.amountCents).toBe(90_000);
    expect(normalized._overrideApplied).toBe(true);
    expect(normalized._requestedAmountCents).toBe(90_000);
  });

  it("does not record a no-op override", () => {
    const [normalized] = normalizeLineAmounts(
      [{ quantity: 1, unitPriceCents: 100_000, amountCents: 100_000, amountOverrideReason: "no-op" }],
      "admin",
    );
    expect(normalized.amountCents).toBe(100_000);
    expect(normalized._overrideApplied).toBe(false);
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

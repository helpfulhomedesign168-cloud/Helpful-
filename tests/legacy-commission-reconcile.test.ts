import { describe, expect, it } from "vitest";
import { matchLegacyCommissionExpenses } from "../server/legacyCommissionReconcile";

describe("legacy commission reconciliation", () => {
  it("matches a unique same-amount same-month auto expense", () => {
    const result = matchLegacyCommissionExpenses(
      [{ id: "legacy", amountCents: 10000, paidAt: "2026-12-01", reference: null }],
      [{ id: "auto", amountCents: 10000, paidAt: "2026-12-02", reference: null, commissionPayoutId: "payout" }],
    );
    expect(result[0].auto?.id).toBe("auto");
  });

  it("does not guess when multiple candidates exist", () => {
    const result = matchLegacyCommissionExpenses(
      [{ id: "legacy", amountCents: 10000, paidAt: "2026-12-01", reference: null }],
      [
        { id: "auto-a", amountCents: 10000, paidAt: "2026-12-02", reference: null, commissionPayoutId: "payout-a" },
        { id: "auto-b", amountCents: 10000, paidAt: "2026-12-03", reference: null, commissionPayoutId: "payout-b" },
      ],
    );
    expect(result[0].auto).toBeNull();
  });
});

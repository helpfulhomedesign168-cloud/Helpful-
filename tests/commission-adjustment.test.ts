import { describe, expect, it } from "vitest";
import { buildCommissionAdjustmentRows } from "../server/commissionAdjustment";

const parent = [{
  invoiceId: "inv-1",
  beneficiaryName: "Milo",
  role: "sales",
  rate: "0.0800",
  baseCents: 100_000,
  commissionCents: 8_000,
  reversalCents: 0,
  netCommissionCents: 8_000,
}];

describe("commission adjustments", () => {
  it("creates no rows when the ledger has not changed", () => {
    expect(buildCommissionAdjustmentRows(parent, [{
      invoiceId: "inv-1",
      beneficiaryName: "Milo",
      role: "sales",
      rate: 0.08,
      baseCents: 100_000,
      commissionCents: 8_000,
      reversalCents: 0,
      netCommissionCents: 8_000,
    }])).toEqual([]);
  });

  it("creates a negative reversal delta after a refund", () => {
    const rows = buildCommissionAdjustmentRows(parent, [{
      invoiceId: "inv-1",
      beneficiaryName: "Milo",
      role: "sales",
      rate: 0.08,
      baseCents: 70_000,
      commissionCents: 5_600,
      reversalCents: 2_400,
      netCommissionCents: 3_200,
    }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].netCommissionCents).toBe(-4_800);
    expect(rows[0].reversalCents).toBe(2_400);
  });

  it("creates a positive row for a new beneficiary", () => {
    const rows = buildCommissionAdjustmentRows(parent, [{
      invoiceId: "inv-1",
      beneficiaryName: "Milo",
      role: "sales",
      rate: 0.08,
      baseCents: 100_000,
      commissionCents: 8_000,
      reversalCents: 0,
      netCommissionCents: 8_000,
    }, {
      invoiceId: "inv-2",
      beneficiaryName: "Don",
      role: "supervisor",
      rate: 0.04,
      baseCents: 100_000,
      commissionCents: 4_000,
      reversalCents: 0,
      netCommissionCents: 4_000,
    }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].beneficiaryName).toBe("Don");
    expect(rows[0].netCommissionCents).toBe(4_000);
  });
});

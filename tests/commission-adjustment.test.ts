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

import { mergeAdjustmentBaseline } from "../server/commissionAdjustment";

describe("cumulative commission adjustments", () => {
  it("uses parent plus prior paid adjustments as the next baseline", () => {
    const parent = [{
      invoiceId: "inv-1", beneficiaryName: "Milo", role: "sales", rate: "0.0800",
      baseCents: 100_000, commissionCents: 8_000, reversalCents: 0, netCommissionCents: 8_000,
    }];
    const prior = [{
      invoiceId: "inv-1", beneficiaryName: "Milo", role: "sales", rate: "0.0800",
      baseCents: -50_000, commissionCents: -4_000, reversalCents: 0, netCommissionCents: -4_000,
    }];
    const current = [{
      invoiceId: "inv-1", beneficiaryName: "Milo", role: "sales", rate: 0.08,
      baseCents: 25_000, commissionCents: 2_000, reversalCents: 0, netCommissionCents: 2_000,
    }];
    const baseline = mergeAdjustmentBaseline(parent, prior);
    expect(baseline[0].netCommissionCents).toBe(4_000);
    expect(buildCommissionAdjustmentRows(baseline, current)[0].netCommissionCents).toBe(-2_000);
  });

  it("normalises same beneficiary roles and whitespace", () => {
    const merged = mergeAdjustmentBaseline([
      { invoiceId: "inv-1", beneficiaryName: " Milo ", role: "sales", rate: "0.08", baseCents: 1, commissionCents: 2, reversalCents: 3, netCommissionCents: -1 },
    ], [
      { invoiceId: "inv-1", beneficiaryName: "Milo", role: "sales", rate: "0.08", baseCents: 2, commissionCents: 4, reversalCents: 1, netCommissionCents: 3 },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].baseCents).toBe(3);
    expect(merged[0].netCommissionCents).toBe(2);
  });
});

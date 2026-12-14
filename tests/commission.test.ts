import { describe, expect, it } from "vitest";
import { commissionRates, commissionReversalShares, commissionShares } from "../server/commission";

const base = {
  totalCents: 100_000,
  salesName: "Sales",
  supervisorName: "Supervisor",
  discountRate: "1",
};

describe("commission rates", () => {
  it("does not pay supervisor/head when team is missing", () => {
    const rates = commissionRates({ ...base, team: null });
    expect(rates.missingTeam).toBe(true);
    expect(rates.sales).toBe(0.08);
    expect(rates.supervisor).toBe(0);
    expect(rates.head).toBe(0);
    expect(commissionShares({ ...base, team: null }, "Head")).toEqual([
      { actorName: "Sales", role: "sales", amountCents: 8000 },
    ]);
  });

  it("keeps sales and supervisor as separate roles when the same person holds both", () => {
    const shares = commissionShares({ ...base, salesName: "Milo", supervisorName: "Milo", team: "A" }, null);
    expect(shares.map((share) => share.role)).toEqual(["sales", "supervisor"]);
    expect(shares.map((share) => share.amountCents)).toEqual([8000, 4000]);
  });

  it("keeps Team A/B rates when team is set", () => {
    expect(commissionRates({ ...base, team: "A" }).supervisor).toBe(0.04);
    expect(commissionRates({ ...base, team: "B" }).head).toBe(0.01);
    expect(commissionRates({ ...base, team: "B", discountRate: "0.9" }).supervisor).toBe(0.02);
    expect(commissionRates({ ...base, team: "C" }).supervisor).toBe(0.03);
    expect(commissionRates({ ...base, team: "C" }).head).toBe(0.01);
    expect(commissionRates({ ...base, team: "C", discountRate: "0.9" }).supervisor).toBe(0.02);
  });
});

describe("commission reversal shares", () => {
  it("returns no reversal for a commission-OFF invoice", () => {
    expect(commissionReversalShares(
      { ...base, team: "A", saleCommissionEligible: false },
      "Head",
      0,
      100_000,
    )).toEqual([]);
  });

  it("excludes CS-only lines from Sale reversal", () => {
    const shares = commissionReversalShares(
      { ...base, totalCents: 105_000, team: "A" },
      "Head",
      5_000,
      105_000,
    );
    expect(shares.find((share) => share.role === "sales")?.amountCents).toBe(8_000);
    expect(shares.find((share) => share.role === "supervisor")?.amountCents).toBe(4_200);
  });

  it("claws back proportionally for a partial refund", () => {
    const shares = commissionReversalShares(
      { ...base, team: "A" },
      "Head",
      0,
      10_000,
    );
    expect(shares.find((share) => share.role === "sales")?.amountCents).toBe(800);
    expect(shares.find((share) => share.role === "supervisor")?.amountCents).toBe(400);
  });
});

import { describe, expect, it } from "vitest";
import { allocateCommissionReversals, commissionReversalKey } from "../server/commissionReversal";

const rows = [
  { role: "sales" as const, name: "Milo", commissionCents: 8000 },
  { role: "supervisor" as const, name: "Milo", commissionCents: 4000 },
];

describe("commission reversal allocation", () => {
  it("keeps a role-qualified reversal on its role", () => {
    const result = allocateCommissionReversals(
      [{ name: "Milo", role: "sales", amountCents: 8000 }],
      rows,
    );
    expect(result.allocations.get(commissionReversalKey("Milo", "sales"))).toBe(8000);
    expect(result.allocations.has(commissionReversalKey("Milo", "supervisor"))).toBe(false);
  });

  it("keeps sales and supervisor reversals separate", () => {
    const result = allocateCommissionReversals([
      { name: "Milo", role: "sales", amountCents: 8000 },
      { name: "Milo", role: "supervisor", amountCents: 4000 },
    ], rows);
    expect(result.allocations.get(commissionReversalKey("Milo", "sales"))).toBe(8000);
    expect(result.allocations.get(commissionReversalKey("Milo", "supervisor"))).toBe(4000);
  });

  it("splits a legacy reversal by commission proportion", () => {
    const result = allocateCommissionReversals([{ name: "Milo", amountCents: 12000 }], rows);
    expect(result.allocations.get(commissionReversalKey("Milo", "sales"))).toBe(8000);
    expect(result.allocations.get(commissionReversalKey("Milo", "supervisor"))).toBe(4000);
    expect(result.unallocatedCents).toBe(0);
  });

  it("gives a supervisor-only legacy reversal to supervisor", () => {
    const result = allocateCommissionReversals(
      [{ name: "Don", amountCents: 4000 }],
      [{ role: "supervisor", name: "Don", commissionCents: 4000 }],
    );
    expect(result.allocations.get(commissionReversalKey("Don", "supervisor"))).toBe(4000);
    expect(result.allocations.has(commissionReversalKey("Don", "sales"))).toBe(false);
  });

  it("does not silently assign an unknown legacy name to sales", () => {
    const result = allocateCommissionReversals([{ name: "Unknown", amountCents: 500 }], rows);
    expect(result.allocations.size).toBe(0);
    expect(result.unallocatedCents).toBe(500);
    expect(result.warningCount).toBe(1);
  });
});

import { describe, expect, it } from "vitest";
import { liabilityInsuranceCents } from "../src/insurance";

describe("liability insurance", () => {
  it("is 3% of the other transaction items", () => {
    expect(liabilityInsuranceCents(10_000)).toBe(300);
    expect(liabilityInsuranceCents(12_600)).toBe(378);
  });

  it("rounds to the nearest cent and never goes negative", () => {
    expect(liabilityInsuranceCents(10_001)).toBe(300);
    expect(liabilityInsuranceCents(-1)).toBe(0);
  });
});

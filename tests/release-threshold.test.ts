import { describe, expect, it } from "vitest";
import { workOrderReleaseCents, workOrderReleaseRate } from "../server/releaseThreshold";

describe("work order release threshold", () => {
  it("uses 30% for self-pay", () => {
    expect(workOrderReleaseRate(["self-pay"])).toBe(0.3);
    expect(workOrderReleaseCents(["self-pay"], 100_000)).toBe(30_000);
    expect(workOrderReleaseCents(["self-pay"], 33_333)).toBe(10_000);
  });

  it("keeps 50% for grant and group-buy", () => {
    expect(workOrderReleaseRate(["grant-80k"])).toBe(0.5);
    expect(workOrderReleaseRate(["group-buy"])).toBe(0.5);
    expect(workOrderReleaseCents(["grant-80k"], 100_000)).toBe(50_000);
    expect(workOrderReleaseCents(["group-buy"], 100_000)).toBe(50_000);
    expect(workOrderReleaseCents(["self-pay", "grant-80k"], 100_000)).toBe(50_000);
  });
});

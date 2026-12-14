import { describe, expect, it } from "vitest";
import { workOrderNumberFromInvoice } from "../server/workOrderNumber";

describe("work order numbering", () => {
  it("includes the year so cross-year numbers cannot collide", () => {
    expect(workOrderNumberFromInvoice("D01260001")).toBe("SD0126001");
    expect(workOrderNumberFromInvoice("D01260101")).toBe("SD0126101");
    expect(workOrderNumberFromInvoice("D01270001")).toBe("SD0127001");
    expect(workOrderNumberFromInvoice("D01270001")).not.toBe(workOrderNumberFromInvoice("D01260001"));
  });

  it("returns null for legacy invoice numbers", () => {
    expect(workOrderNumberFromInvoice("DINV26120001")).toBeNull();
  });
});

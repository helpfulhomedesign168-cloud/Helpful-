import { describe, expect, it } from "vitest";
import { workOrderNumberFromInvoice } from "../server/workOrderNumber";

describe("work order numbering", () => {
  it("follows the invoice prefix and sequence", () => {
    expect(workOrderNumberFromInvoice("D01260001")).toBe("SD0101");
    expect(workOrderNumberFromInvoice("T01260099")).toBe("ST0199");
    expect(workOrderNumberFromInvoice("H05260100")).toBe("SH05100");
  });

  it("returns null for legacy invoice numbers", () => {
    expect(workOrderNumberFromInvoice("DINV26120001")).toBeNull();
  });
});

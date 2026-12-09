import { describe, expect, it } from "vitest";
import { formatInvoiceNumber, invoiceNumberPrefix } from "../server/invoiceNumber";

describe("invoice number prefix", () => {
  it("maps the team and salesperson codes", () => {
    expect(invoiceNumberPrefix("Karen", "Don")).toBe("D4");
    expect(invoiceNumberPrefix("珊", "雄")).toBe("H6");
    expect(invoiceNumberPrefix("Jason", "圖")).toBe("T01");
    expect(invoiceNumberPrefix("Nicolelam", "Don")).toBe("D5");
    expect(invoiceNumberPrefix("milo", "圖")).toBe("T04");
  });

  it("formats the 2-digit year and 4-digit sequence", () => {
    expect(formatInvoiceNumber("D4", "2026-12-09", 1)).toBe("D4260001");
    expect(formatInvoiceNumber("T01", "2026-12-09", 12)).toBe("T01260012");
    expect(formatInvoiceNumber("D4", "2027-01-02", 1)).toBe("D4270001");
  });

  it("rejects unknown names instead of falling back to the old format", () => {
    expect(() => invoiceNumberPrefix("Unknown", "Don")).toThrow("未能識別 Sales");
    expect(() => invoiceNumberPrefix("Karen", "Unknown")).toThrow("未能識別 Sales 主管");
  });
});

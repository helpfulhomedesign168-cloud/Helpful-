import { describe, expect, it } from "vitest";
import { hasCapability } from "../server/permissions";
import {
  agingBucket,
  agingDays,
  isValidMonth,
  hktMonthRange,
  shiftHktMonth,
  escapeLike,
  hktDate,
  netBilledCents,
  netCollectedCents,
  outstandingForStatus,
  refundStatus,
  validateDateRange,
} from "../server/accounting";

describe("accounting R1 formulas", () => {
  it("derives refund status from paid amount", () => {
    expect(refundStatus(100_000, 0)).toBe("none");
    expect(refundStatus(100_000, 30_000)).toBe("partial");
    expect(refundStatus(100_000, 100_000)).toBe("full");
    expect(refundStatus(0, 10_000)).toBe("full");
  });

  it("never produces negative net values", () => {
    expect(netBilledCents(100_000, 30_000)).toBe(70_000);
    expect(netCollectedCents(100_000, 30_000)).toBe(70_000);
    expect(netBilledCents(10_000, 20_000)).toBe(0);
    expect(netCollectedCents(10_000, 20_000)).toBe(0);
  });

  it("does not count refunded/voided invoices as outstanding", () => {
    expect(outstandingForStatus("issued", 100_000, 40_000, 0)).toBe(60_000);
    expect(outstandingForStatus("paid", 100_000, 100_000, 0)).toBe(0);
    expect(outstandingForStatus("refunded", 100_000, 100_000, 30_000)).toBe(0);
    expect(outstandingForStatus("voided", 100_000, 40_000, 0)).toBe(0);
  });

  it("uses HKT dates for period boundaries", () => {
    expect(hktDate("2026-01-31T15:30:00.000Z")).toBe("2026-01-31");
    expect(hktDate("2026-01-31T16:30:00.000Z")).toBe("2026-02-01");
  });

  it("keeps accounting permissions separated", () => {
    expect(hasCapability("finance_supervisor", "report.read")).toBe(true);
    expect(hasCapability("finance_supervisor", "payment.read")).toBe(true);
    expect(hasCapability("finance_supervisor", "receipt.issue")).toBe(false);
    expect(hasCapability("finance", "report.read")).toBe(true);
    expect(hasCapability("invoice_clerk", "payment.read")).toBe(true);
    expect(hasCapability("invoice_clerk", "report.read")).toBe(false);
    expect(hasCapability("cs", "report.read")).toBe(false);
    expect(hasCapability("cs", "payment.read")).toBe(false);
    expect(hasCapability("finance_supervisor", "commission.payout")).toBe(true);
    expect(hasCapability("admin", "commission.payout")).toBe(true);
    expect(hasCapability("finance", "commission.payout")).toBe(false);
    expect(hasCapability("finance", "expense.manage")).toBe(true);
    expect(hasCapability("finance_supervisor", "expense.manage")).toBe(true);
    expect(hasCapability("invoice_clerk", "expense.manage")).toBe(false);
  });

  it("calculates AR aging bucket boundaries", () => {
    expect(agingBucket(0)).toBe("0-30");
    expect(agingBucket(30)).toBe("0-30");
    expect(agingBucket(31)).toBe("31-60");
    expect(agingBucket(60)).toBe("31-60");
    expect(agingBucket(61)).toBe("61-90");
    expect(agingBucket(90)).toBe("61-90");
    expect(agingBucket(91)).toBe("90+");
    expect(agingDays("2026-03-01", "2026-01-30")).toBe(30);
  });

  it("builds HKT month boundaries and handles year rollover", () => {
    expect(hktMonthRange("2026-12").start.toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(hktMonthRange("2026-12").end.toISOString()).toBe("2026-12-31T16:00:00.000Z");
    expect(shiftHktMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftHktMonth("2026-12", 1)).toBe("2027-01");
  });

  it("validates month values, including impossible months", () => {
    expect(isValidMonth("2026-01")).toBe(true);
    expect(isValidMonth("2026-12")).toBe(true);
    expect(isValidMonth("2026-13")).toBe(false);
    expect(isValidMonth("2026-00")).toBe(false);
    expect(isValidMonth("2026-1")).toBe(false);
  });

  it("validates inclusive ranges and escapes LIKE wildcards", () => {
    expect(validateDateRange("2026-01-01", "2026-01-31").ok).toBe(true);
    expect(validateDateRange("2026-02-01", "2026-01-31").ok).toBe(false);
    expect(validateDateRange("2026-13-01", "2026-12-31").ok).toBe(false);
    expect(escapeLike("A_B%")).toBe("A\\_B\\%");
  });
});

describe("work order invoice line permission", () => {
  it("allows CS to amend invoices for work-order additions", () => {
    expect(hasCapability("cs", "invoice.amend")).toBe(true);
    expect(hasCapability("cs_supervisor", "invoice.amend")).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { distributeCustomPlan } from "../src/paymentPlan";

const total = 776_000;

describe("custom payment plan distribution", () => {
  it("puts the remainder after the first installment into the second row", () => {
    const rows = distributeCustomPlan([
      { label: "第一期訂金", amount: "1000" },
      { label: "尾數", amount: "" },
    ], total);
    expect(rows.map((row) => row.amount)).toEqual(["1000", "6760.00"]);
  });

  it("splits the remainder when a third installment is added", () => {
    const rows = distributeCustomPlan([
      { label: "第一期訂金", amount: "1000" },
      { label: "第2期", amount: "" },
      { label: "第3期", amount: "" },
    ], total);
    expect(rows.map((row) => row.amount)).toEqual(["1000", "3380.00", "3380.00"]);
  });

  it("splits the remainder into thirds when another installment is added", () => {
    const rows = distributeCustomPlan([
      { label: "第一期訂金", amount: "1000" },
      { label: "第2期", amount: "" },
      { label: "第3期", amount: "" },
      { label: "第4期", amount: "" },
    ], total);
    expect(rows.map((row) => row.amount)).toEqual(["1000", "2253.33", "2253.33", "2253.34"]);
  });
});

export const REPORT_TIMEZONE = "Asia/Hong_Kong";
export const REPORT_TIMEZONE_OFFSET = "+08:00";

export type RefundStatus = "none" | "partial" | "full";

export function refundStatus(validPaidCents: number, refundedCents: number): RefundStatus {
  if (refundedCents <= 0) return "none";
  if (validPaidCents <= 0 || refundedCents >= validPaidCents) return "full";
  return "partial";
}

export function netCollectedCents(validPaidCents: number, refundedCents: number) {
  return Math.max(0, validPaidCents - refundedCents);
}

export function netBilledCents(totalCents: number, refundedCents: number) {
  return Math.max(0, totalCents - refundedCents);
}

export function outstandingForStatus(
  status: string,
  totalCents: number,
  validPaidCents: number,
  refundedCents: number,
) {
  if (refundedCents > 0 || status === "refunded" || status === "partially_refunded" || status === "voided") return 0;
  return Math.max(0, totalCents - validPaidCents);
}

export function isValidDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateDateRange(from: string | undefined, to: string | undefined) {
  if (!isValidDate(from) || !isValidDate(to)) {
    return { ok: false as const, message: "日期格式必須為 YYYY-MM-DD。" };
  }
  if (from > to) {
    return { ok: false as const, message: "開始日期不可晚於結束日期。" };
  }
  return { ok: true as const, from, to };
}

export function hktDate(value: Date | string) {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: REPORT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function hktPeriod(value: Date | string, groupBy: "month" | "day") {
  return groupBy === "month" ? hktDate(value).slice(0, 7) : hktDate(value);
}

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}


export type AgingBucket = "0-30" | "31-60" | "61-90" | "90+";

export function agingBucket(ageDays: number): AgingBucket {
  if (ageDays <= 30) return "0-30";
  if (ageDays <= 60) return "31-60";
  if (ageDays <= 90) return "61-90";
  return "90+";
}

export function agingDays(asOf: string, invoiceDate: string) {
  const asOfTime = new Date(`${asOf}T00:00:00Z`).getTime();
  const invoiceTime = new Date(`${invoiceDate}T00:00:00Z`).getTime();
  return Math.max(0, Math.floor((asOfTime - invoiceTime) / 86400000));
}


export function isValidMonth(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5));
  return month >= 1 && month <= 12;
}


export function shiftHktMonth(month: string, delta: number) {
  const [year, mon] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function hktMonthRange(month: string) {
  const nextMonth = shiftHktMonth(month, 1);
  return {
    start: new Date(`${month}-01T00:00:00+08:00`),
    end: new Date(`${nextMonth}-01T00:00:00+08:00`),
  };
}

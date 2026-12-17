import type { ApiPayment, InvoiceDetailData } from "./api/client";

export const INVOICE_FIRST_PAGE_ITEMS = 7;
export const INVOICE_CONTINUATION_ITEMS = 10;

export type InvoicePlanRow = { label: string; percentage: number; amountCents: number };

export function combinedCustomerValue(primary: string | null | undefined, secondary: string | null | undefined) {
  return [primary, secondary].map((value) => value?.trim()).filter(Boolean).join(" / ");
}

export function invoiceDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year ? `${day} / ${month} / ${year}` : value;
}

export function cleanDocumentDescription(value: string) {
  return value
    .replace(/按成交金額\s*3%\s*計算/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

export function invoiceLineDescription(line: InvoiceDetailData["lines"][number]) {
  return cleanDocumentDescription([
    line.name,
    line.notes,
    line.productStyleText,
    line.showReasonOnInvoice ? line.priceAdjustmentReason : null,
  ].filter((value): value is string => Boolean(value?.trim())).join("\n"));
}

export function formatQuantity(value: string | number): string {
  const text = String(value).trim();
  const match = text.match(/^(-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) return text;
  const number = Number(match[1]);
  return Number.isFinite(number) ? `${String(number)}${match[2]}` : text;
}

export function invoiceQuantity(line: InvoiceDetailData["lines"][number]) {
  const formatted = formatQuantity(line.quantity).trim();
  return /項$/.test(formatted) ? formatted : `${formatted} 項`;
}

export function invoiceUnitPrice(line: InvoiceDetailData["lines"][number]) {
  const quantity = Number(line.quantity);
  return quantity > 0 ? line.amountCents / quantity : line.unitPriceCents;
}

export function invoiceLineIsTotalPrice(line: Pick<InvoiceDetailData["lines"][number], "priceAdjustmentCents">) {
  return (line.priceAdjustmentCents ?? 0) !== 0;
}

export function invoiceAmounts(invoice: InvoiceDetailData) {
  const subtotalCents = invoice.lines.reduce((sum, line) => sum + line.amountCents, 0);
  const totalCents = invoice.totalCents;
  const adjustmentCents = totalCents - subtotalCents;
  const plan = invoice.paymentStatus?.installments?.length
    ? invoice.paymentStatus.installments.map((stage) => ({
        label: `第${stage.installment}期${stage.label ? ` · ${stage.label}` : ""}`,
        percentage: stage.percentage,
        amountCents: stage.amountCents,
      }))
    : [
        { label: "第1期 · 訂金", percentage: 30, amountCents: Math.round(totalCents * 0.3) },
        { label: "第2期 · 餘款", percentage: 70, amountCents: totalCents - Math.round(totalCents * 0.3) },
      ];
  const depositCents = plan[0]?.amountCents ?? 0;
  const balanceCents = Math.max(0, totalCents - depositCents);
  return { subtotalCents, totalCents, adjustmentCents, plan, depositCents, balanceCents };
}

export function splitInvoicePages<T>(items: T[]) {
  if (items.length <= INVOICE_FIRST_PAGE_ITEMS) return [items];
  const pages: T[][] = [items.slice(0, INVOICE_FIRST_PAGE_ITEMS)];
  for (let index = INVOICE_FIRST_PAGE_ITEMS; index < items.length; index += INVOICE_CONTINUATION_ITEMS) {
    pages.push(items.slice(index, index + INVOICE_CONTINUATION_ITEMS));
  }
  return pages;
}


export type InvoiceDocumentLine = {
  id: string;
  description: string;
  quantity: string;
  unitPriceCents: number;
  amountCents: number;
  /** A manually agreed total: render the amount as 總價, not units × unit price. */
  isTotalPrice?: boolean;
};

export type InvoiceDocumentData = {
  number: string;
  date: string;
  isoDate?: string;
  customer: { name: string; phone: string; address: string };
  categories: string[];
  lines: InvoiceDocumentLine[];
  subtotalCents: number;
  totalCents: number;
  adjustmentCents: number;
  plan: InvoicePlanRow[];
  notes?: string | null;
  handwrittenNumber?: string | null;
  depositPayment?: { date: string; method: string };
};

const PAYMENT_METHOD_NAMES: Record<string, string> = { cash: "現金", fps: "轉數快", transfer: "銀行轉帳", cheque: "支票", na: "NA" };

export function depositPaymentFromPayments(payments: ApiPayment[]) {
  const deposit = payments
    .filter((payment) => payment.status === "valid")
    .sort((a, b) => a.paidAt.localeCompare(b.paidAt))[0];
  return {
    date: deposit ? invoiceDate(deposit.paidAt) : "—",
    method: deposit ? (PAYMENT_METHOD_NAMES[deposit.method] ?? deposit.method) : "—",
  };
}

export function invoiceDocumentFromLive(invoice: InvoiceDetailData, payments: ApiPayment[] = []): InvoiceDocumentData {
  const amounts = invoiceAmounts(invoice);
  return {
    number: invoice.number,
    date: invoiceDate(invoice.invoiceDate ?? invoice.createdAt),
    isoDate: invoice.invoiceDate ?? invoice.createdAt,
    customer: {
      name: combinedCustomerValue(invoice.customer.name, invoice.customer.contactName),
      phone: combinedCustomerValue(invoice.customer.phone, invoice.customer.contactPhone),
      address: invoice.customer.address || invoice.customer.district || "—",
    },
    categories: invoice.categories,
    lines: invoice.lines.map((line) => ({
      id: line.id,
      description: invoiceLineDescription(line),
      quantity: invoiceQuantity(line),
      unitPriceCents: invoiceUnitPrice(line),
      amountCents: line.amountCents,
      isTotalPrice: invoiceLineIsTotalPrice(line),
    })),
    subtotalCents: amounts.subtotalCents,
    totalCents: amounts.totalCents,
    adjustmentCents: amounts.adjustmentCents,
    plan: amounts.plan,
    notes: invoice.notes,
    handwrittenNumber: invoice.handwrittenNumber ?? null,
    depositPayment: depositPaymentFromPayments(payments),
  };
}

import type { InvoiceDetailData } from "./api/client";
import type { InvoiceDocumentData } from "./invoiceLayout";
import { cleanDocumentDescription, combinedCustomerValue, formatQuantity, invoiceDate } from "./invoiceLayout";

export type MunicipalDocumentOrder = {
  id: string;
  number: string;
  createdAt: string;
  discountCents?: number | null;
  notes?: string | null;
  salesName?: string | null;
  supervisorName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerContactName?: string | null;
  customerContactPhone?: string | null;
  customerAddress?: string | null;
  customerDistrict?: string | null;
  invoice: { id: string; number: string; invoiceDate?: string | null; handwrittenNumber?: string | null };
  lines: Array<{
    id: string;
    name: string;
    description?: string | null;
    quantity: string;
    unit: string;
    unitPriceCents: number;
    amountCents: number;
  }>;
};

function documentLines(order: MunicipalDocumentOrder) {
  return order.lines.map((line) => ({
    id: line.id,
    description: cleanDocumentDescription([line.name, line.description].filter((value): value is string => Boolean(value?.trim())).join("\n")),
    quantity: `${formatQuantity(line.quantity)}${line.unit ? ` ${line.unit}` : ""}`,
    unitPriceCents: Number(line.quantity) > 0 ? line.amountCents / Number(line.quantity) : line.unitPriceCents,
    amountCents: line.amountCents,
  }));
}

export function municipalDocumentData(order: MunicipalDocumentOrder): InvoiceDocumentData {
  const lines = documentLines(order);
  const subtotalCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
  const discountCents = order.discountCents ?? 0;
  const totalCents = Math.max(0, subtotalCents - discountCents);
  return {
    number: order.number,
    date: invoiceDate(order.invoice.invoiceDate ?? order.createdAt),
    isoDate: order.invoice.invoiceDate ?? order.createdAt,
    customer: {
      name: combinedCustomerValue(order.customerName, order.customerContactName) || "—",
      phone: combinedCustomerValue(order.customerPhone, order.customerContactPhone) || "—",
      address: order.customerAddress || order.customerDistrict || "—",
    },
    categories: [],
    lines,
    subtotalCents,
    totalCents,
    adjustmentCents: -discountCents,
    plan: [],
    notes: order.notes,
    handwrittenNumber: order.invoice.handwrittenNumber ?? null,
  };
}

export function municipalExportInvoice(order: MunicipalDocumentOrder): InvoiceDetailData {
  const data = municipalDocumentData(order);
  return {
    id: order.id,
    number: order.number,
    status: "issued",
    categories: [],
    totalCents: data.totalCents,
    validPaidCents: 0,
    salesName: order.salesName ?? null,
    createdAt: order.invoice.invoiceDate ?? order.createdAt,
    customerName: data.customer.name,
    customerPhone: data.customer.phone,
    currentVersion: 1,
    supervisorName: order.supervisorName ?? null,
    grantApplicationNumber: null,
    grantApprovedAmountCents: null,
    discountCents: order.discountCents ?? 0,
    notes: order.notes ?? null,
    customer: {
      id: order.id,
      name: data.customer.name,
      phone: data.customer.phone,
      whatsapp: null,
      address: data.customer.address,
      district: order.customerDistrict ?? null,
    },
    lines: order.lines.map((line) => ({
      id: line.id,
      name: line.name,
      position: null,
      quantity: line.quantity,
      unit: line.unit,
      unitPriceCents: Number(line.quantity) > 0 ? Math.round(line.amountCents / Number(line.quantity)) : line.unitPriceCents,
      amountCents: line.amountCents,
      notes: line.description ?? null,
    })),
    version: { id: order.id, versionNo: 1, reason: null, createdAt: order.createdAt },
  } as InvoiceDetailData;
}

export function needsAdditionalInvoice(invoiceStatus: string, hasPayments: boolean) {
  return hasPayments || invoiceStatus === "completed";
}

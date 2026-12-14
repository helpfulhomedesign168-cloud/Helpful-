/** Invoice format: TeamLetter + SalesCode(2) + YY(2) + annual sequence. */
export function workOrderNumberFromInvoice(invoiceNumber: string): string | null {
  const match = invoiceNumber.match(/^([A-Z])(\d{2})(\d{2})(\d+)$/);
  if (!match) return null;
  // Include the invoice YY in the work-order number as well. Omitting it
  // made 2026 and 2027 invoices with the same sales code/sequence collide.
  return `S${match[1]}${match[2]}${match[3]}${String(Number(match[4])).padStart(3, "0")}`;
}

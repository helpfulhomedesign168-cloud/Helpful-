/** Invoice format: TeamLetter + SalesCode(2) + YY(2) + annual sequence. */
export function workOrderNumberFromInvoice(invoiceNumber: string): string | null {
  const match = invoiceNumber.match(/^([A-Z])(\d{2})\d{2}(\d+)$/);
  if (!match) return null;
  return `S${match[1]}${match[2]}${String(Number(match[3])).padStart(2, "0")}`;
}

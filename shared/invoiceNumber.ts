const SALES_CODES: Record<string, string> = {
  "文文": "1",
  "文文b mm": "1",
  "桐": "3",
  "karen": "4",
  "nicole": "5",
  "nicolelam": "5",
  "nicole lam": "5",
  "珊": "6",
  "飛": "8",
  "紅": "9",
  "jason": "01",
  "lo": "02",
  "elsa": "03",
  "milo": "04",
};

const SUPERVISOR_TEAMS: Record<string, "D" | "H" | "T"> = {
  don: "D",
  "雄": "H",
  "圖": "T",
};

export class InvoiceNumberingError extends Error {
  code = "INVOICE_NUMBERING_ERROR";
}

export function invoiceNumberPrefix(salesName?: string | null, supervisorName?: string | null) {
  const sales = salesName?.trim().toLowerCase() ?? "";
  const supervisor = supervisorName?.trim().toLowerCase() ?? "";
  const salesCode = SALES_CODES[sales];
  const team = SUPERVISOR_TEAMS[supervisor];
  if (!salesCode) throw new InvoiceNumberingError(`未能識別 Sales「${salesName ?? ""}」的發票編號。`);
  if (!team) throw new InvoiceNumberingError(`未能識別 Sales 主管「${supervisorName ?? ""}」的 Team。`);
  return `${team}${salesCode}`;
}

export function invoiceNumberYear(date: string) {
  return date.slice(2, 4);
}

export function formatInvoiceNumber(prefix: string, date: string, allocated: number) {
  return `${prefix}${invoiceNumberYear(date)}${String(allocated).padStart(4, "0")}`;
}

export function invoiceNumberPreview(salesName?: string | null, supervisorName?: string | null, date?: string | null) {
  if (!salesName || !supervisorName || !date) return "待建立";
  try {
    return `${invoiceNumberPrefix(salesName, supervisorName)}${invoiceNumberYear(date)}（待建立）`;
  } catch {
    return "待建立";
  }
}

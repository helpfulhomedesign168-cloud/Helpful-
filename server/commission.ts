type InvoiceCommissionInput = {
  totalCents: number;
  salesName: string | null;
  supervisorName: string | null;
  team: string | null;
  discountRate: string | number | null;
};

export function commissionRates(invoice: InvoiceCommissionInput) {
  const rate = Number(invoice.discountRate ?? 1);
  const low = Number.isFinite(rate) && rate < 0.95;
  const hasTeam = ["A", "B", "C"].includes(invoice.team ?? "");
  return {
    low,
    missingTeam: !hasTeam,
    sales: low ? 0.06 : 0.08,
    supervisor: !hasTeam ? 0 : invoice.team === "A" ? (low ? 0.03 : 0.04) : (low ? 0.02 : 0.03),
    head: invoice.team === "B" || invoice.team === "C" ? 0.01 : 0,
  };
}

export function commissionShares(
  invoice: InvoiceCommissionInput,
  headName: string | null,
) {
  const rates = commissionRates(invoice);
  const shares: Array<{ actorName: string; role: "sales" | "supervisor" | "head"; amountCents: number }> = [];
  const add = (name: string | null, rate: number, role: "sales" | "supervisor" | "head") => {
    if (!name?.trim() || rate <= 0) return;
    shares.push({
      actorName: name.trim(),
      role,
      amountCents: Math.round(invoice.totalCents * rate),
    });
  };
  add(invoice.salesName, rates.sales, "sales");
  add(invoice.supervisorName, rates.supervisor, "supervisor");
  if (rates.head > 0) add(headName, rates.head, "head");
  return shares;
}

export function commissionTotalCents(
  invoice: InvoiceCommissionInput,
  headName: string | null,
) {
  return commissionShares(invoice, headName).reduce(
    (sum, share) => sum + share.amountCents,
    0,
  );
}


/** Commission clawback for a completed refund, using the same bases as the ledger. */
export function commissionReversalShares(
  invoice: InvoiceCommissionInput & { saleCommissionEligible?: boolean },
  headName: string | null,
  excludedCents: number,
  refundAmountCents: number,
) {
  const rates = commissionRates(invoice);
  const totalCents = Math.max(0, invoice.totalCents);
  const ratio = totalCents > 0 ? Math.min(1, Math.max(0, refundAmountCents) / totalCents) : 0;
  const eligible = invoice.saleCommissionEligible !== false;
  if (!eligible || ratio <= 0) return [] as Array<{ actorName: string; role: "sales" | "supervisor" | "head"; amountCents: number }>;
  const saleBaseCents = Math.max(0, totalCents - Math.max(0, excludedCents));
  const shares: Array<{ actorName: string; role: "sales" | "supervisor" | "head"; amountCents: number }> = [];
  const add = (name: string | null, rate: number, baseCents: number, role: "sales" | "supervisor" | "head") => {
    if (!name?.trim() || rate <= 0) return;
    const amountCents = Math.round(baseCents * rate * ratio);
    if (amountCents > 0) shares.push({ actorName: name.trim(), role, amountCents });
  };
  add(invoice.salesName, rates.sales, saleBaseCents, "sales");
  add(invoice.supervisorName, rates.supervisor, totalCents, "supervisor");
  if (rates.head > 0) add(headName, rates.head, totalCents, "head");
  return shares;
}

/** Commission shares using the same eligible/exclusion basis as the ledger. */
export function invoiceCommissionShares(
  invoice: InvoiceCommissionInput & { saleCommissionEligible?: boolean },
  headName: string | null,
  excludedCents: number,
) {
  const rates = commissionRates(invoice);
  const eligible = invoice.saleCommissionEligible !== false;
  const saleBaseCents = eligible ? Math.max(0, invoice.totalCents - Math.max(0, excludedCents)) : 0;
  const shares: Array<{ actorName: string; role: "sales" | "supervisor" | "head"; amountCents: number }> = [];
  const add = (name: string | null, rate: number, baseCents: number, role: "sales" | "supervisor" | "head") => {
    if (!eligible || !name?.trim() || rate <= 0) return;
    shares.push({ actorName: name.trim(), role, amountCents: Math.round(baseCents * rate) });
  };
  add(invoice.salesName, rates.sales, saleBaseCents, "sales");
  add(invoice.supervisorName, rates.supervisor, invoice.totalCents, "supervisor");
  if (rates.head > 0) add(headName, rates.head, invoice.totalCents, "head");
  return shares;
}
export type CommissionReversalLike = {
  amount?: number;
  amountCents?: number;
  [key: string]: unknown;
};

export function normalizeCommissionReversals(reversals: unknown) {
  if (!Array.isArray(reversals)) return [];
  return reversals.filter((item): item is CommissionReversalLike => Boolean(item) && typeof item === "object").map((item) => {
    if (typeof item.amountCents === "number") return item;
    if (typeof item.amount === "number") {
      return { ...item, amountCents: Math.round(item.amount * 100) };
    }
    return item;
  });
}

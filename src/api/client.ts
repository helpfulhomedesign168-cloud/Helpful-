export const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

const responseCache = new Map<string, { expires: number; data: unknown }>();
const CACHE_TTL_MS = 15_000;

export function clearApiCache() {
  responseCache.clear();
}

type RefreshHandler = () => Promise<string | null>;
let refreshHandler: RefreshHandler | null = null;

export function setAuthRefreshHandler(handler: RefreshHandler | null) {
  refreshHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  token: string | null,
  init?: RequestInit,
  retry = true,
): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const cacheKey = `${token ?? ""}|${path}`;
  if (method === "GET") {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) return cached.data as T;
  } else {
    responseCache.clear();
  }
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (response.status === 401 && retry && refreshHandler) {
    const refreshed = await refreshHandler().catch(() => null);
    if (refreshed) {
      return apiRequest<T>(path, refreshed, init, false);
    }
  }
  const body = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string } }
    | null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.code ?? "API_ERROR",
      body?.error?.message ?? "伺服器未能完成請求。",
    );
  }
  if (method === "GET") {
    responseCache.set(cacheKey, {
      expires: Date.now() + CACHE_TTL_MS,
      data: body,
    });
  }
  return body as T;
}

export type InvoiceSummary = {
  id: string;
  number: string;
  status: string;
  categories: string[];
  discountRate?: string | number;
  team?: string | null;
  invoiceDate?: string | null;
  isAdditional?: boolean;
  saleCommissionEligible?: boolean;
  parentInvoiceId?: string | null;
  parentInvoiceNumber?: string | null;
  totalCents: number;
  validPaidCents: number;
  pendingPaidCents?: number;
  salesName: string | null;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  customerDistrict?: string | null;
  workOrderId?: string | null;
  workOrderCsOwnerRole?: string | null;
};

export type InvoiceDetailData = InvoiceSummary & {
  currentVersion: number;
  priceAdjustmentCents?: number;
  priceAdjustmentReason?: string | null;
  refundedCents?: number;
  netPaidCents?: number;
  refundStatus?: "none" | "partial" | "full";
  outstandingCents?: number;
  supervisorName: string | null;
  grantApplicationNumber: string | null;
  grantApprovedAmountCents: number | null;
  handwrittenTotalCents?: number | null;
  handwrittenNumber?: string | null;
  handwrittenProofUrl?: string | null;
  discountCents?: number;
  financialsRedacted?: boolean;
  team?: string | null;
  isAdditional?: boolean;
  parentInvoiceId?: string | null;
  parentInvoiceNumber?: string | null;
  notes?: string | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    whatsapp: string | null;
    contactName?: string | null;
    contactPhone?: string | null;
    address: string | null;
    district: string | null;
  };
  lines: {
    id: string;
    serviceId?: string | null;
    name: string;
    position: string | null;
    quantity: string;
    measure?: "area" | "length" | "quantity" | "fixed" | null;
    length?: number | null;
    width?: number | null;
    dimensionUnit?: "呎" | "寸" | null;
    unit: string;
    unitPriceCents: number;
    amountCents: number;
    priceAdjustmentCents?: number;
    priceAdjustmentReason?: string | null;
    productStyleText?: string | null;
    notes?: string | null;
    showReasonOnInvoice?: boolean;
    autoCreateService?: boolean;
    commissionExcludedForSales?: boolean;
    isTotalPrice?: boolean;
    variationKind?: "deduction" | null;
  }[];
  version: { id: string; versionNo: number; reason: string | null; createdAt: string };
  workOrder?: { id: string; number: string; status: string; csOwnerId?: string | null; csOwnerRole?: string | null } | null;
  paymentStatus?: {
    validPaidCents: number;
    pendingPaidCents: number;
    percentPaid: number;
    completed: boolean;
    installments: Array<{
      installment: number;
      label: string;
      percentage: number;
      amountCents: number;
      cumulativeCents: number;
      receivedCents: number;
      pendingCents: number;
      status: "locked" | "awaiting_payment" | "under_review" | "ready_receipt" | "receipted";
      paymentIds: string[];
      receiptIds: string[];
    }>;
  };
};

export type ApiPayment = {
  id: string;
  installment: number;
  amountCents: number;
  method: string;
  paymentAccount?: string | null;
  status: string;
  paidAt: string;
  reference: string | null;
  notes: string | null;
  proofFileId?: string | null;
  proofFilename?: string | null;
  proofUrl?: string | null;
  proofs?: Array<{ id: string; filename: string; url: string | null }>;
};

export async function apiUpload<T>(
  path: string,
  token: string | null,
  formData: FormData,
  retry = true,
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: formData,
  });
  if (response.status === 401 && retry && refreshHandler) {
    const refreshed = await refreshHandler().catch(() => null);
    if (refreshed) return apiUpload<T>(path, refreshed, formData, false);
  }
  const body = (await response.json().catch(() => null)) as
    | { error?: { code?: string; message?: string } }
    | null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.error?.code ?? "API_ERROR",
      body?.error?.message ?? "上載失敗。",
    );
  }
  responseCache.clear();
  return body as T;
}

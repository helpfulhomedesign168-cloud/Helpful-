import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, PenLine, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError, type ApiPayment, type InvoiceDetailData, type InvoiceSummary } from "../api/client";
import {
  Badge,
  Button,
  CategoryChips,
  Dialog,
  Empty,
  Field,
  PageHead,
  Search,
  Section,
} from "../components/ui";
import { METHOD_NAMES, money } from "../domain/types";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import { exportInvoiceListExcel } from "../exportInvoiceListExcel";

function todayLocal() {
  // Business date must follow Hong Kong time, not the browser/OS timezone.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function hktDateInput(value: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
}

const STATUS_LABELS: Record<string, string> = {
  issued: "未收訂金",
  partially_paid: "收款中",
  paid: "已收足",
  released: "已發工程部",
  completed: "已完成工程",
  voided: "已退訂",
  refunded: "已退款",
  partially_refunded: "部分退款",
};

function statusLabel(status: string) {
  return STATUS_LABELS[status] ?? status;
}

function invoiceStatusLabel(invoice: { status: string; validPaidCents?: number; workOrderId?: string | null; workOrderCsOwnerRole?: string | null }) {
  if (invoice.status === "completed") return "已完成工程";
  if (["voided", "refunded", "partially_refunded"].includes(invoice.status)) return "已退訂";
  if (invoice.workOrderCsOwnerRole === "group_buy_cs") return "已發團購部";
  if (invoice.workOrderId) return "已發工程部";
  if (Number(invoice.validPaidCents ?? 0) > 0) return "已收部分訂金";
  return "未收訂金";
}

const BANK_ACCOUNTS = {
  bank: ["中國銀行 012 866 2028 1718", "匯豐銀行 004 521 363952 838"],
  fps: ["中國銀行 130341225", "匯豐銀行 130739378"],
} as const;

function accountOptions(method: string) {
  if (method === "na") return [];
  return method === "fps" ? BANK_ACCOUNTS.fps : BANK_ACCOUNTS.bank;
}

const INVOICE_STATUS_FILTERS = [
  ["issued", "未收訂金"],
  ["partial_deposit", "已收部分訂金"],
  ["released_engineering", "已發工程部"],
  ["released_group_buy", "已發團購部"],
  ["voided", "已退訂"],
  ["completed", "已完成工程"],
] as const;
const INVOICE_CATEGORY_FILTERS = [
  ["group-buy", "團購"],
  ["grant-80k", "8萬"],
  ["self-pay", "自費"],
] as const;

function MultiCheckboxFilter({ label, options, selected, onChange }: {
  label: string;
  options: Array<readonly [string, string]>;
  selected: string[] | null;
  onChange: (selected: string[]) => void;
}) {
  const active = selected ?? options.map(([value]) => value);
  const allSelected = options.length > 0 && active.length === options.length;
  return <details className="multi-filter">
    <summary>{allSelected ? label : `${label} (${active.length})`}</summary>
    <div className="multi-filter-menu">
      {options.map(([value, optionLabel]) => <label key={value}>
        <input type="checkbox" checked={active.includes(value)} onChange={() => onChange(active.includes(value) ? active.filter((item) => item !== value) : [...active, value])} />
        {optionLabel}
      </label>)}
    </div>
  </details>;
}

export function LiveInvoices() {
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [search, setSearch] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[] | null>(null);
  const [selectedSales, setSelectedSales] = useState<string[] | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[] | null>(null);
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState(`${todayLocal().slice(0, 8)}01`);
  const [exportTo, setExportTo] = useState(todayLocal());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [rows, setRows] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ limit: "100" });
    if (search.trim()) params.set("q", search.trim());
    apiRequest<InvoiceSummary[]>(`/invoices?${params}`, accessToken)
      .then((data) => {
        if (!cancelled) setRows(data);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "無法讀取發票。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, search]);

  const salesNames = Array.from(new Set(rows.map((row) => row.salesName).filter((name): name is string => Boolean(name)))).sort();
  const activeStatuses = selectedStatuses ?? INVOICE_STATUS_FILTERS.map(([value]) => value);
  const activeSales = selectedSales ?? salesNames;
  const activeCategories = selectedCategories ?? INVOICE_CATEGORY_FILTERS.map(([value]) => value);
  const visibleRows = rows
    .filter((row) => activeSales.includes(row.salesName ?? ""))
    .filter((row) => row.categories.some((category) => activeCategories.includes(category)))
    .filter((row) => {
      const terminal = ["completed", "voided", "refunded", "partially_refunded"].includes(row.status);
      return activeStatuses.some((status) => {
        if (status === "completed") return row.status === "completed";
        if (status === "voided") return ["voided", "refunded", "partially_refunded"].includes(row.status);
        if (status === "released_engineering") return Boolean(row.workOrderId) && row.workOrderCsOwnerRole !== "group_buy_cs" && !terminal;
        if (status === "released_group_buy") return Boolean(row.workOrderId) && row.workOrderCsOwnerRole === "group_buy_cs" && !terminal;
        if (status === "issued") return !row.workOrderId && !terminal && Number(row.validPaidCents ?? 0) <= 0;
        if (status === "partial_deposit") return !row.workOrderId && !terminal && Number(row.validPaidCents ?? 0) > 0;
        return false;
      });
    })
    .sort((a, b) => {
      const byDate = b.createdAt.localeCompare(a.createdAt);
      if (byDate !== 0) return sortOrder === "newest" ? byDate : -byDate;
      return sortOrder === "newest" ? b.number.localeCompare(a.number) : a.number.localeCompare(b.number);
    });

  async function exportList() {
    if (!exportFrom || !exportTo || exportFrom > exportTo) {
      setExportError("請選擇有效的日期範圍。");
      return;
    }
    const rowsToExport = visibleRows.filter((invoice) => {
      const day = (invoice.invoiceDate ?? invoice.createdAt).slice(0, 10);
      return day >= exportFrom && day <= exportTo;
    });
    setExporting(true);
    setExportError("");
    try {
      await exportInvoiceListExcel(rowsToExport.map((invoice) => ({
        invoiceNumber: invoice.number,
        invoiceDate: (invoice.invoiceDate ?? invoice.createdAt).slice(0, 10),
        customerName: invoice.customerName,
        customerPhone: invoice.customerPhone,
        customerAddress: invoice.customerAddress || invoice.customerDistrict || "—",
        salesName: invoice.salesName || "—",
        totalCents: invoice.totalCents,
        validPaidCents: invoice.validPaidCents,
        outstandingCents: Math.max(0, invoice.totalCents - invoice.validPaidCents),
        percent: invoice.totalCents ? Math.round((invoice.validPaidCents / invoice.totalCents) * 100) : 0,
        category: invoice.categories.map((category) => category === "group-buy" ? "團購" : category === "grant-80k" ? "8萬" : category === "self-pay" ? "自費" : category).join("、"),
        status: invoiceStatusLabel(invoice),
      })), exportFrom, exportTo);
      setExportOpen(false);
    } catch {
      setExportError("未能匯出單據列表。");
    } finally {
      setExporting(false);
    }
  }

  async function deleteInvoice(invoice: InvoiceSummary) {
    if (!["invoice_clerk", "finance_supervisor", "admin"].includes(user?.role ?? "")) return;
    if (!window.confirm(`確認刪除 ${invoice.number}？此動作不可復原。`)) return;
    setDeleting(invoice.id);
    setError("");
    try {
      await apiRequest(`/invoices/${invoice.id}`, accessToken, { method: "DELETE" });
      setRows((current) => current.filter((row) => row.id !== invoice.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能刪除發票。");
    } finally {
      setDeleting("");
    }
  }

  return (
    <>
      <PageHead title="單據管理" actions={<Button onClick={() => { setExportError(""); setExportOpen(true); }}><Download size={18} /> 匯出</Button>} />
      <div className="list-panel">
        <div className="submission-toolbar invoice-toolbar">
          <Search value={search} onChange={setSearch} placeholder="搜尋 Invoice／客戶／電話" />
          <div className="submission-filters">
            <MultiCheckboxFilter label="全部狀態" options={[...INVOICE_STATUS_FILTERS]} selected={selectedStatuses} onChange={setSelectedStatuses} />
            <select aria-label="排序" value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}><option value="newest">最新至最舊</option><option value="oldest">最舊至最新</option></select>
            <MultiCheckboxFilter label="全部 Sales" options={salesNames.map((name) => [name, name] as const)} selected={selectedSales} onChange={setSelectedSales} />
            <MultiCheckboxFilter label="全部種類" options={[...INVOICE_CATEGORY_FILTERS]} selected={selectedCategories} onChange={setSelectedCategories} />
          </div>
        </div>
        {loading ? (
          <p className="muted">正在讀取 Supabase 發票…</p>
        ) : error ? (
          <Empty title="未能讀取發票" description={error} />
        ) : visibleRows.length === 0 ? (
          <Empty title="暫無 Invoice" description="API 已接通；建立發票功能會在下一步接入。" />
        ) : (
          <div className="table-scroll">
            <table className="invoice-list-table">
              <thead>
                <tr>
                  <th>Invoice單</th>
                  <th>開單日期</th>
                  <th>客戶</th>
                  <th>Sales</th>
                  <th>收款進度</th>
                  <th>分類</th>
                  <th>狀態</th>
                  <th className="numeric">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((invoice) => {
                  const percent = invoice.totalCents
                    ? Math.round((invoice.validPaidCents / invoice.totalCents) * 100)
                    : 0;
                  return (
                    <tr
                      key={invoice.id}
                      className="invoice-clickable-row"
                      tabIndex={0}
                      onMouseEnter={() =>
                        void apiRequest(`/invoices/${invoice.id}`, accessToken).catch(() => {})
                      }
                      onFocus={() =>
                        void apiRequest(`/invoices/${invoice.id}`, accessToken).catch(() => {})
                      }
                      onClick={() => nav(`/invoices/${invoice.id}`)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          nav(`/invoices/${invoice.id}`);
                        }
                      }}
                    >
                      <td><div className="invoice-number-cell"><strong>{invoice.number}</strong>{invoice.isAdditional && <small>後加單{invoice.parentInvoiceNumber ? ` · ${invoice.parentInvoiceNumber}` : ""}</small>}</div></td>
                      <td>{(invoice.invoiceDate ?? invoice.createdAt).slice(0, 10)}</td>
                      <td><strong>{invoice.customerName}</strong><small>{invoice.customerAddress || invoice.customerDistrict || "—"}</small></td>
                      <td>{invoice.salesName || "—"}</td>
                      <td>
                        <div className="payment-progress">
                          <div className="payment-progress-label">
                            <span>已核 {money(invoice.validPaidCents / 100)}</span>
                            <strong>{percent}%</strong>
                          </div>
                          <div className="payment-progress-track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                            <span style={{ width: `${Math.min(100, percent)}%` }} />
                          </div>
                        </div>
                      </td>
                      <td><CategoryChips categories={invoice.categories as never} /></td>
                      <td><Badge strong={invoice.status === "completed"}>{invoiceStatusLabel(invoice)}</Badge></td>
                      <td className="numeric">
                        <div className="invoice-row-actions">
                        {["invoice_clerk", "finance_supervisor", "admin"].includes(user?.role ?? "") && <button
                          type="button"
                          className="icon-button"
                          aria-label={`修改${invoice.number}`}
                          title="修改單"
                          onClick={(event) => {
                            event.stopPropagation();
                            nav(`/invoices/${invoice.id}/edit`);
                          }}
                        >
                          <PenLine size={19} />
                        </button>}
                        {["invoice_clerk", "finance_supervisor", "admin"].includes(user?.role ?? "") && invoice.validPaidCents === 0 && ["issued", "partially_paid"].includes(invoice.status) && (
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`刪除${invoice.number}`}
                            title="刪除未收款發票"
                            disabled={deleting === invoice.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              void deleteInvoice(invoice);
                            }}
                          >
                            <Trash2 size={18} />
                          </button>
                        )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {exportOpen && (
        <Dialog title="匯出單據列表" onClose={() => setExportOpen(false)}>
          <form onSubmit={(event) => { event.preventDefault(); void exportList(); }}>
            {exportError && <p className="form-error">{exportError}</p>}
            <div className="form-grid two">
              <Field label="由日期" required><input type="date" required value={exportFrom} onChange={(event) => setExportFrom(event.target.value)} /></Field>
              <Field label="至日期" required><input type="date" required value={exportTo} onChange={(event) => setExportTo(event.target.value)} /></Field>
            </div>
            <div className="dialog-actions">
              <Button type="button" onClick={() => setExportOpen(false)}>取消</Button>
              <Button type="submit" variant="primary" disabled={exporting}>{exporting ? "匯出中…" : "匯出"}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function LiveInvoiceDetail() {
  const { id = "" } = useParams();
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [payments, setPayments] = useState<ApiPayment[]>([]);
  const [error, setError] = useState("");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentStage, setPaymentStage] = useState(1);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("fps");
  const [paymentAccount, setPaymentAccount] = useState<string>(BANK_ACCOUNTS.fps[0]);
  const [paymentCustody, setPaymentCustody] = useState<"company" | "sales">("company");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayLocal);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentProofFiles, setPaymentProofFiles] = useState<Array<{ id: string; filename: string; url: string | null }>>([]);
  const [proofUploading, setProofUploading] = useState(false);
  const paymentProofInputRef = useRef<HTMLInputElement | null>(null);
  const [paymentNotice, setPaymentNotice] = useState("");
  const [editingPayment, setEditingPayment] = useState<ApiPayment | null>(null);
  const [editPaymentAmount, setEditPaymentAmount] = useState("");
  const [editPaymentDate, setEditPaymentDate] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] = useState("fps");
  const [editPaymentAccount, setEditPaymentAccount] = useState<string>(BANK_ACCOUNTS.fps[0]);
  const [editReceiptDate, setEditReceiptDate] = useState("");
  const [editPaymentReference, setEditPaymentReference] = useState("");
  const [editPaymentNotes, setEditPaymentNotes] = useState("");
  const [editProofs, setEditProofs] = useState<Array<{ id: string; filename: string; url: string | null }>>([]);
  const [editProofUploading, setEditProofUploading] = useState(false);
  const editProofInputRef = useRef<HTMLInputElement | null>(null);
  const [editPaymentSaving, setEditPaymentSaving] = useState(false);
  const [receipts, setReceipts] = useState<Record<string, { id: string; number: string; issuedAt: string }>>({});
  const [receiptDialog, setReceiptDialog] = useState<{ payment: ApiPayment; existing?: { id: string; number: string; issuedAt: string } } | null>(null);
  const [receiptDate, setReceiptDate] = useState(todayLocal);
  const [exporting, setExporting] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundSaving, setRefundSaving] = useState(false);
  const [refundError, setRefundError] = useState("");

  const canViewPayments = !["admin_staff", "cs", "group_buy_cs", "cs_supervisor"].includes(user?.role ?? "");
  const canIssueReceipt = ["invoice_clerk", "admin"].includes(user?.role ?? "");
  const canEditPayment = ["invoice_clerk", "admin"].includes(user?.role ?? "");
  const canValidatePayment = ["invoice_clerk", "finance", "finance_supervisor", "admin"].includes(user?.role ?? "");
  const canRelease = ["invoice_clerk", "admin", "admin_staff"].includes(user?.role ?? "");
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken),
      canViewPayments ? apiRequest<ApiPayment[]>(`/invoices/${id}/payments`, accessToken) : Promise.resolve([]),
    ])
      .then(([detail, paymentRows]) => {
        if (cancelled) return;
        setInvoice(detail);
        setPayments(paymentRows);
        void loadReceipts();
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "無法讀取發票。");
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, id]);

  async function loadReceipts(nonce = Date.now()) {
    if (!canViewPayments) return {};
    const result = await apiRequest<{ items: Array<{ id: string; number: string; paymentId: string; issuedAt: string }> }>(`/receipts?invoiceId=${id}&pageSize=100&_=${nonce}`, accessToken).catch(() => ({ items: [] }));
    const map: Record<string, { id: string; number: string; issuedAt: string }> = {};
    for (const item of result.items ?? []) map[item.paymentId] = { id: item.id, number: item.number, issuedAt: item.issuedAt };
    setReceipts(map);
    return map;
  }

  async function reload() {
    const nonce = Date.now();
    const [detail, paymentRows] = await Promise.all([
      apiRequest<InvoiceDetailData>(`/invoices/${id}?_=${nonce}`, accessToken),
      canViewPayments ? apiRequest<ApiPayment[]>(`/invoices/${id}/payments?_=${nonce}`, accessToken) : Promise.resolve([]),
    ]);
    setInvoice(detail);
    setPayments(paymentRows);
    await loadReceipts(nonce);
  }

  async function uploadProofFiles(files: File[], mode: "payment" | "edit") {
    if (!files.length || !accessToken) return;
    if (mode === "payment") setProofUploading(true);
    else setEditProofUploading(true);
    setPaymentNotice("");
    try {
      for (const file of files) {
        const data = new FormData();
        data.append("file", file);
        const uploaded = await apiUpload<{ id: string; filename: string; url: string | null }>(`/invoices/${id}/proofs`, accessToken, data);
        if (mode === "payment") setPaymentProofFiles((current) => [...current, uploaded]);
        else setEditProofs((current) => [...current, uploaded]);
      }
    } catch (e) {
      setPaymentNotice(e instanceof ApiError ? e.message : "付款證明上載失敗。");
    } finally {
      if (mode === "payment") setProofUploading(false);
      else setEditProofUploading(false);
    }
  }

  async function registerPayment(
    event: React.FormEvent | null,
    confirm = true,
  ) {
    event?.preventDefault();
    if (!accessToken) return;
    setPaymentSaving(true);
    setPaymentNotice("");
    try {
      const createdPayment = await apiRequest<ApiPayment>(`/invoices/${id}/payments`, accessToken, {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          installment: paymentStage,
          amountCents: Math.round(Number(paymentAmount) * 100),
          method: paymentMethod,
          paymentAccount: paymentAccount || undefined,
          custody: paymentCustody,
          cleared: confirm,
          paidAt: paymentDate,
          reference: paymentReference.trim() || undefined,
          notes: paymentNotes.trim() || undefined,
          confirm,
          proofFileIds: paymentProofFiles.map((proof) => proof.id),
        }),
      });
      setPaymentOpen(false);
      setPaymentAmount("");
      setPaymentAccount(BANK_ACCOUNTS.fps[0]);
      setPaymentCustody("company");
      setPaymentProofFiles([]);
      setPaymentReference("");
      setPaymentNotes("");
      setPaymentNotice(
        confirm
          ? "付款已確認，Invoice 已更新。"
          : "已儲存待核對，會計核對後才計入有效收款。",
      );
      // Force a clean read after the transaction; cached GET/reload can otherwise
      // leave the dialog showing "未登記" even though the payment was committed.
      void createdPayment;
      window.location.reload();
    } catch (e) {
      setPaymentNotice(e instanceof ApiError ? e.message : "付款登記失敗。");
    } finally {
      setPaymentSaving(false);
    }
  }

  function openReceiptDialog(payment: ApiPayment) {
    const existing = receipts[payment.id];
    setReceiptDialog({ payment, existing });
    setReceiptDate(existing ? hktDateInput(existing.issuedAt) : todayLocal());
  }

  async function saveReceiptDate(event: React.FormEvent) {
    event.preventDefault();
    if (!receiptDialog || !accessToken) return;
    try {
      if (receiptDialog.existing) {
        await apiRequest(`/receipts/${receiptDialog.existing.id}`, accessToken, {
          method: "PATCH",
          body: JSON.stringify({ issuedAt: receiptDate }),
        });
      } else {
        await apiRequest(`/invoices/${id}/payments/${receiptDialog.payment.id}/receipt`, accessToken, {
          method: "POST",
          body: JSON.stringify({ issuedAt: receiptDate }),
        });
      }
      setReceiptDialog(null);
      await loadReceipts();
      setPaymentNotice("收據日期已更新。");
    } catch (e) {
      setPaymentNotice(e instanceof ApiError ? e.message : "未能更新收據日期。");
    }
  }

  function openPaymentEdit(payment: ApiPayment) {
    setEditingPayment(payment);
    setEditPaymentAmount(String(payment.amountCents / 100));
    setEditPaymentDate(payment.paidAt);
    setEditPaymentMethod(payment.method);
    setEditPaymentAccount(payment.paymentAccount ?? accountOptions(payment.method)[0] ?? "");
    setEditReceiptDate(receipts[payment.id] ? hktDateInput(receipts[payment.id].issuedAt) : "");
    setEditPaymentReference(payment.reference ?? "");
    setEditPaymentNotes(payment.notes ?? "");
    setEditProofs(payment.proofs?.length
      ? payment.proofs
      : payment.proofUrl
        ? [{ id: payment.proofFileId ?? "", filename: payment.proofFilename ?? "付款證明", url: payment.proofUrl }]
        : []);
    setPaymentNotice("");
  }

  async function updatePayment(event: React.FormEvent) {
    event.preventDefault();
    if (!editingPayment || !accessToken) return;
    setEditPaymentSaving(true);
    setPaymentNotice("");
    try {
      await apiRequest(`/invoices/${id}/payments/${editingPayment.id}`, accessToken, {
        method: "PATCH",
        body: JSON.stringify({
          amountCents: Math.round((Number(editPaymentAmount) || 0) * 100),
          paidAt: editPaymentDate,
          method: editPaymentMethod,
          paymentAccount: editPaymentAccount || null,
          reference: editPaymentReference.trim() || null,
          notes: editPaymentNotes.trim() || null,
          proofFileIds: editProofs.map((proof) => proof.id).filter(Boolean),
        }),
      });
      if (receipts[editingPayment.id] && editReceiptDate) {
        await apiRequest(`/receipts/${receipts[editingPayment.id].id}`, accessToken, {
          method: "PATCH",
          body: JSON.stringify({ issuedAt: editReceiptDate }),
        });
      }
      setEditingPayment(null);
      await reload();
      setPaymentNotice("付款資料已更新。");
    } catch (e) {
      setPaymentNotice(e instanceof ApiError ? e.message : "未能更新付款資料。");
    } finally {
      setEditPaymentSaving(false);
    }
  }

  if (error) return <Empty title="未能讀取發票" description={error} action={<button className="btn" onClick={() => nav("/invoices")}>返回</button>} />;
  if (!invoice) return <p className="muted">正在讀取發票…</p>;

  const percent = invoice.totalCents ? Math.round((invoice.validPaidCents / invoice.totalCents) * 100) : 0;
  const activeStage = invoice.paymentStatus?.installments.find((stage) => stage.installment === paymentStage);
  const stageRemainingCents = activeStage
    ? Math.max(0, activeStage.amountCents - activeStage.receivedCents - activeStage.pendingCents)
    : 0;
  const totalOccupiedCents = (invoice.paymentStatus?.installments ?? []).reduce(
    (sum, stage) => sum + stage.receivedCents + stage.pendingCents,
    0,
  );
  const totalRemainingCents = Math.max(0, invoice.totalCents - totalOccupiedCents);
  const paymentAmountCents = Math.round((Number(paymentAmount) || 0) * 100);
  const paymentOverTotal = paymentAmountCents > totalRemainingCents;
  const paymentTone = percent >= 100 ? "tone-complete" : percent >= 50 ? "tone-half" : percent > 0 ? "tone-started" : "tone-empty";
  const nextStage = invoice.paymentStatus?.installments.find(
    (stage) => stage.status !== "locked" && stage.amountCents > stage.receivedCents + stage.pendingCents,
  );
  async function openRefund() {
    if (!accessToken || !invoice) return;
    setRefundError("");
    try {
      const cases = await apiRequest<Array<{ id: string; invoiceId: string }>>("/cancellation-cases", accessToken);
      const existing = cases.find((item) => item.invoiceId === invoice.id);
      if (existing) {
        nav(`/cancellation-cases/${existing.id}`);
        return;
      }
      setRefundOpen(true);
    } catch (e) {
      setRefundError(e instanceof ApiError ? e.message : "未能讀取退款個案。");
      setRefundOpen(true);
    }
  }

  async function validatePayment(payment: ApiPayment) {
    if (!accessToken || !canValidatePayment) return;
    if (!window.confirm(`確認此筆 HK$${(payment.amountCents / 100).toLocaleString("zh-HK")} 收款已到帳？確認後會計入有效收款。`)) return;
    try {
      await apiRequest(`/invoices/${id}/payments/${payment.id}/validate`, accessToken, {
        method: "POST",
        body: JSON.stringify({ cleared: true }),
      });
      await reload();
      setPaymentNotice("付款已核對為有效，Invoice 已更新。");
    } catch (e) {
      setPaymentNotice(e instanceof ApiError ? e.message : "未能核對收款。");
    }
  }

  function selectPaymentStage(value: number) {
    setPaymentStage(value);
    const stage = invoice?.paymentStatus?.installments.find((row) => row.installment === value);
    if (stage) setPaymentAmount(String(Math.max(0, stage.amountCents - stage.receivedCents - stage.pendingCents) / 100));
  }

  function openPayment(stage: { installment: number; amountCents: number; receivedCents: number; pendingCents: number }) {
    setPaymentStage(stage.installment);
    setPaymentAmount(String(Math.max(0, stage.amountCents - stage.receivedCents - stage.pendingCents) / 100));
    setPaymentDate(todayLocal());
    setPaymentProofFiles([]);
    setPaymentReference("");
    setPaymentNotes("");
    setPaymentNotice("");
    setPaymentOpen(true);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <button className="icon-button" onClick={() => nav("/invoices")} aria-label="返回單據管理"><ArrowLeft size={20} /></button>
          <p className="eyebrow">Invoice · Live API</p>
          <h1>{invoice.number}</h1>
        </div>
        <div className="page-actions">
          <Button onClick={() => nav(`/documents/invoice/${id}`)}>列印 Invoice</Button>
          <Button
            disabled={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                await exportLiveInvoiceExcel(invoice);
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? "匯出中…" : "匯出 Excel"}
          </Button>
          {["finance", "finance_supervisor", "admin"].includes(user?.role ?? "") && (
            <Button variant="secondary" onClick={() => void openRefund()}>
              退款
            </Button>
          )}
          {canRelease && !invoice.workOrder && !["voided", "refunded", "partially_refunded", "completed"].includes(invoice.status) && <Button variant="primary" onClick={() => nav(`/invoices/${id}/step4`)}>出工程單</Button>}
          <Badge strong={invoice.status === "completed"}>{invoiceStatusLabel({ ...invoice, workOrderId: invoice.workOrder?.id ?? invoice.workOrderId, workOrderCsOwnerRole: invoice.workOrder?.csOwnerRole ?? invoice.workOrderCsOwnerRole })}</Badge>
        </div>
      </div>
      <div className="list-panel invoice-detail-panel">
        <div className={`invoice-summary-grid ${canViewPayments ? "" : "compact"}`}>
          <div><span>成交總額</span><strong>{money(invoice.totalCents / 100)}</strong></div>
          {canViewPayments && <div><span>已核有效收款</span><strong>{money(invoice.validPaidCents / 100)} · {percent}%</strong>{(invoice.refundedCents ?? 0) > 0 && <small>已退款 {money((invoice.refundedCents ?? 0) / 100)} · 淨收 {money((invoice.netPaidCents ?? invoice.validPaidCents) / 100)}</small>}</div>}
          {canViewPayments && <div className="invoice-balance-card"><span>尚欠餘額</span><strong className={(invoice.outstandingCents ?? Math.max(0, invoice.totalCents - invoice.validPaidCents)) > 0 ? "balance-outstanding" : "balance-settled"}>{money((invoice.outstandingCents ?? Math.max(0, invoice.totalCents - invoice.validPaidCents)) / 100)}</strong>{(invoice.outstandingCents ?? Math.max(0, invoice.totalCents - invoice.validPaidCents)) > 0 ? <small>未收足</small> : <small>{invoice.refundedCents ? "已退款／已收清" : "已收清"}</small>}</div>}
          <div><span>客戶</span><strong>{invoice.customer.name}</strong><small>{invoice.customer.phone}</small></div>
        </div>
        {invoice.workOrder && <p className="release-gate-note">已出工程單：{invoice.workOrder.number}（{invoice.workOrder.status === "assigned" ? "已安排" : invoice.workOrder.status === "unassigned" ? "待分配" : invoice.workOrder.status}）</p>}
        {!invoice.workOrder && !["voided", "refunded", "partially_refunded", "completed"].includes(invoice.status) && <p className="release-gate-note">尚未出工程單：可由公司命脈決定即時出工程單，毋須等收款達指定金額。</p>}
        <div className="form-grid two">
          <div><span className="muted">發票日期</span><p>{invoice.createdAt.slice(0, 10)}</p></div>
          <div><span className="muted">Sales</span><p>{invoice.salesName || "—"}{invoice.team ? ` · Team ${invoice.team}` : ""}{invoice.isAdditional ? " · 後加單" : ""}</p></div>
        </div>
        {(() => {
          const variationLines = invoice.lines.filter((line) => line.variationKind === "deduction" || line.commissionExcludedForSales);
          if (!variationLines.length) return null;
          const addedCents = variationLines.filter((line) => line.amountCents > 0 && line.variationKind !== "deduction").reduce((sum, line) => sum + line.amountCents, 0);
          const deductedCents = variationLines.filter((line) => line.variationKind === "deduction").reduce((sum, line) => sum + Math.abs(line.amountCents), 0);
          const originalTotalCents = invoice.totalCents - addedCents + deductedCents;
          return <Section title="工程變更紀錄">
            <div className="invoice-summary-grid">
              <div><span>原單總額</span><strong>{money(originalTotalCents / 100)}</strong></div>
              <div><span>工程後加</span><strong>+{money(addedCents / 100)}</strong></div>
              <div><span>工程後減</span><strong>−{money(deductedCents / 100)}</strong></div>
              <div><span>修訂總額</span><strong>{money(invoice.totalCents / 100)}</strong></div>
            </div>
            <div className="table-scroll">
              <table className="invoice-list-table live-work-table">
                <thead><tr><th>類型</th><th>工程項目</th><th>備註</th><th className="numeric">變更金額</th></tr></thead>
                <tbody>
                  {variationLines.map((line) => <tr key={line.id}>
                    <td><Badge>{line.variationKind === "deduction" ? "後減" : "後加"}</Badge></td>
                    <td><strong>{line.name}</strong></td>
                    <td>{line.notes || "—"}</td>
                    <td className="numeric">{money(line.amountCents / 100)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </Section>;
        })()}
        <h2 className="section-title">工程項目</h2>
        <div className="table-scroll">
          <table className="invoice-list-table live-work-table">
            <thead><tr><th>項目</th><th>數量</th><th>價錢</th><th className="numeric">金額</th></tr></thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id}>
                  <td><strong>{line.name}</strong>{line.productStyleText && <small>{line.productStyleText}</small>}{line.notes && <small>{line.notes}</small>}</td>
                  <td>{Number.isFinite(Number(line.quantity)) ? String(Number(line.quantity)) : line.quantity} 項</td>
                  <td>{money((Number(line.quantity) > 0 ? line.amountCents / Number(line.quantity) : line.unitPriceCents) / 100)}</td>
                  <td className="numeric">{money(line.amountCents / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canViewPayments && <Section title="收款狀況及收據" action={
          <div className="payment-section-actions">
            <CategoryChips categories={invoice.categories as never} />
            {["invoice_clerk", "admin"].includes(user?.role ?? "") && nextStage && <Button onClick={() => openPayment(nextStage)}><Plus size={18} /> 登記收款</Button>}
          </div>
        }>
          <p className="muted">每筆付款先核對為有效款，之後可獨立發出收據；付款證明只在開單／會計工作區可見。</p>
          {paymentNotice && <p className="muted">{paymentNotice}</p>}
          <div className="payment-progress">
            <div className="payment-plan-track" role="progressbar" aria-valuenow={Math.min(100, percent)} aria-valuemin={0} aria-valuemax={100}>
              {(invoice.paymentStatus?.installments ?? []).map((stage) => {
                const paidRatio = stage.amountCents > 0 ? Math.min(100, (stage.receivedCents / stage.amountCents) * 100) : 0;
                const pendingRatio = stage.amountCents > 0 ? Math.min(100 - paidRatio, (stage.pendingCents / stage.amountCents) * 100) : 0;
                return <div className="payment-plan-segment" key={stage.installment} style={{ flexGrow: stage.amountCents || 1 }}>
                  {pendingRatio > 0 && <span className="payment-plan-segment-pending" style={{ width: `${pendingRatio}%` }} />}
                  <span className={`payment-plan-segment-paid ${paymentTone}`} style={{ width: `${paidRatio}%` }} />
                </div>;
              })}
            </div>
            <div className="payment-stage-markers">
              {(invoice.paymentStatus?.installments ?? []).map((stage, index, all) => {
                const left = invoice.totalCents ? (stage.cumulativeCents / invoice.totalCents) * 100 : 0;
                const fullyCovered = stage.receivedCents >= stage.amountCents;
                const status = stage.status === "locked" ? "待前一期" : stage.status === "under_review" ? "待核對" : stage.status === "ready_receipt" && invoice.validPaidCents >= invoice.totalCents ? "已達成" : stage.status === "ready_receipt" ? "可發收據" : stage.status === "receipted" ? "已達成" : "待收款";
                return <div className={`payment-stage-marker ${index === all.length - 1 ? "last" : ""}`} key={stage.installment} style={{ left: `${left}%` }}>
                  <span className="payment-stage-tick" />
                  <span className="payment-stage-name">第{stage.installment}期 {stage.label} <strong>{stage.percentage}%</strong></span>
                  <span className={`payment-stage-state ${stage.status === "receipted" || (fullyCovered && invoice.validPaidCents >= invoice.totalCents) ? "done" : ""}`}>{status}</span>
                </div>;
              })}
            </div>
          </div>
          <div className="payment-ledger-list">
            {payments.length === 0 ? <p className="muted">尚未登記任何收款。</p> : payments.map((payment) => (
              <div className="payment-ledger-row" key={payment.id}>
                <div className="payment-ledger-main">
                  <strong>{money(payment.amountCents / 100)}</strong>
                  <Badge strong={payment.status === "valid"}>{payment.status === "valid" ? "已核" : payment.status === "pending" ? "待核對" : "已退回"}</Badge>
                  <small>第{payment.installment}期 · {payment.paidAt} · {METHOD_NAMES[payment.method as keyof typeof METHOD_NAMES] || payment.method}{payment.paymentAccount ? ` · ${payment.paymentAccount}` : ""} · {payment.reference || "未填參考"}</small>
                </div>
                <div className="payment-ledger-actions">
                  {(payment.proofs?.length ? payment.proofs : payment.proofUrl ? [{ id: payment.proofFileId ?? payment.id, filename: payment.proofFilename ?? "付款證明", url: payment.proofUrl }] : []).map((proof, index) => proof.url ? <a className="payment-proof-link" key={proof.id || index} href={proof.url} target="_blank" rel="noreferrer">{proof.filename || `付款證明 ${index + 1}`}</a> : null)}
                  {canValidatePayment && payment.status === "pending" && <Button variant="primary" onClick={() => void validatePayment(payment)}>核對收款</Button>}
                  {canEditPayment && ["valid", "pending"].includes(payment.status) && <Button variant="ghost" onClick={() => openPaymentEdit(payment)}><PenLine size={16} /> 編輯</Button>}
                  {canIssueReceipt && payment.status === "valid" && !receipts[payment.id] && <Button variant="ghost" onClick={() => openReceiptDialog(payment)}>出收據</Button>}
                  {receipts[payment.id] && <Button variant="ghost" onClick={() => nav(`/documents/receipt/${receipts[payment.id].id}`)}>查看收據</Button>}
                </div>
              </div>
            ))}
          </div>
        </Section>}
        {refundOpen && (
        <Dialog title="建立退款個案" onClose={() => setRefundOpen(false)}>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (!accessToken) return;
              setRefundSaving(true);
              setRefundError("");
              try {
                const created = await apiRequest<{ id: string; invoiceId: string; status: string }>(
                  "/cancellation-cases",
                  accessToken,
                  {
                    method: "POST",
                    body: JSON.stringify({ invoiceId: invoice.id, reason: refundReason }),
                  },
                );
                setRefundOpen(false);
                nav(`/cancellation-cases/${created.id}`);
              } catch (e) {
                if (e instanceof ApiError && e.code === "CASE_EXISTS") {
                  try {
                    const cases = await apiRequest<Array<{ id: string; invoiceId: string }>>("/cancellation-cases", accessToken);
                    const existing = cases.find((item) => item.invoiceId === invoice.id);
                    if (existing) {
                      setRefundOpen(false);
                      nav(`/cancellation-cases/${existing.id}`);
                      return;
                    }
                  } catch {
                    // Fall through to the original error.
                  }
                }
                setRefundError(e instanceof ApiError ? e.message : "未能建立退款個案。");
              } finally {
                setRefundSaving(false);
              }
            }}
          >
            <p className="muted">此個案會交會計處理；Invoice 及收款紀錄不會即時改動。</p>
            <Field label="退款原因" required>
              <textarea
                rows={3}
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                required
              />
            </Field>
            {refundError && <p className="auth-error">{refundError}</p>}
            <div className="dialog-actions">
              <Button type="button" onClick={() => setRefundOpen(false)}>取消</Button>
              <Button type="submit" variant="danger" disabled={refundSaving}>
                {refundSaving ? "建立中…" : "建立退款個案"}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {editingPayment && (
        <Dialog title="編輯收款" onClose={() => setEditingPayment(null)}>
          <form onSubmit={updatePayment}>
            <p className="dialog-intro">第{editingPayment.installment}期</p>
            {paymentNotice && <p className="form-error">{paymentNotice}</p>}
            <Field label="付款金額" required><input type="number" min="0.01" step="0.01" required value={editPaymentAmount} onChange={(event) => setEditPaymentAmount(event.target.value)} /></Field>
            <div className="form-grid two">
              <Field label="入數日期" required><input type="date" value={editPaymentDate} onChange={(event) => setEditPaymentDate(event.target.value)} required /></Field>
              <Field label="入數方式" required><select value={editPaymentMethod} onChange={(event) => { const next = event.target.value; setEditPaymentMethod(next); setEditPaymentAccount(accountOptions(next)[0] ?? ""); }}><option value="fps">FPS</option><option value="transfer">銀行轉賬</option><option value="cash">現金</option><option value="cheque">支票</option><option value="na">N/A</option></select></Field>
            </div>
            {accountOptions(editPaymentMethod).length > 0 && <Field label="入數戶口" required>
              <div className="payment-account-options">
                {accountOptions(editPaymentMethod).map((account) => <label key={account}><input type="radio" name="edit-payment-account" checked={editPaymentAccount === account} onChange={() => setEditPaymentAccount(account)} /> {account}</label>)}
              </div>
            </Field>}
            {receipts[editingPayment.id] && <Field label="出收據日期" required><input type="date" value={editReceiptDate} onChange={(event) => setEditReceiptDate(event.target.value)} required /></Field>}
            <Field label="參考編號"><input value={editPaymentReference} onChange={(event) => setEditPaymentReference(event.target.value)} placeholder="例如：轉數快參考編號" /></Field>
            <Field label="備註"><input value={editPaymentNotes} onChange={(event) => setEditPaymentNotes(event.target.value)} placeholder="付款備註" /></Field>
            <Field label="付款證明">
              {editProofs.length > 0 && <div className="payment-proof-links">
                {editProofs.map((proof, index) => proof.url ? <a key={proof.id || index} href={proof.url} target="_blank" rel="noreferrer">{proof.filename || `付款證明 ${index + 1}`}</a> : <span key={proof.id || index}>{proof.filename || `付款證明 ${index + 1}`}</span>)}
              </div>}
              <Button type="button" onClick={() => editProofInputRef.current?.click()} disabled={editProofUploading}><Plus size={16} /> 新增上載</Button>
              <input
                ref={editProofInputRef}
                type="file"
                multiple
                style={{ display: "none" }}
                accept="image/jpeg,image/png,image/webp,application/pdf"
                disabled={editProofUploading}
                onChange={(event) => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length) void uploadProofFiles(files, "edit");
                }}
              />
              {editProofUploading && <small className="muted">上載中…</small>}
            </Field>
            <div className="dialog-actions">
              <Button type="button" onClick={() => setEditingPayment(null)}>取消</Button>
              <Button type="submit" variant="primary" disabled={editPaymentSaving || editProofUploading || !editPaymentDate || (Number(editPaymentAmount) || 0) <= 0}>{editPaymentSaving ? "儲存中…" : "儲存修改"}</Button>
            </div>
          </form>
        </Dialog>
      )}

      {receiptDialog && (
        <Dialog title={receiptDialog.existing ? "修改收據日期" : "出收據"} onClose={() => setReceiptDialog(null)}>
          <form onSubmit={saveReceiptDate}>
            <p className="dialog-intro">第{receiptDialog.payment.installment}期 · HK${(receiptDialog.payment.amountCents / 100).toLocaleString("zh-HK", { minimumFractionDigits: 2 })}</p>
            <Field label="出收據日期" required><input type="date" value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} required /></Field>
            <div className="dialog-actions">
              <Button type="button" onClick={() => setReceiptDialog(null)}>取消</Button>
              <Button type="submit" variant="primary">儲存</Button>
            </div>
          </form>
        </Dialog>
      )}

      {paymentOpen && (
          <Dialog title={`登記第${paymentStage}期款`} onClose={() => setPaymentOpen(false)}>
            <form onSubmit={(event) => registerPayment(event, true)}>
              {paymentNotice && <p className="form-error">{paymentNotice}</p>}
              <p className="payment-stage-limit">本期最低應收：<strong>{money(stageRemainingCents / 100)}</strong><span className="payment-stage-divider">·</span>可預收至：<strong>{money(totalRemainingCents / 100)}</strong>{paymentOverTotal && <span className="form-error"> 已超過發票尚可收金額</span>}</p>
              <div className="form-grid two">
                <Field label="期數" required>
                  <select value={paymentStage} onChange={(event) => selectPaymentStage(Number(event.target.value))}>
                    {(invoice.paymentStatus?.installments ?? []).map((stage) => (
                      <option key={stage.installment} value={stage.installment}>{stage.label}（尚欠 {money(Math.max(0, stage.amountCents - stage.receivedCents - stage.pendingCents) / 100)}）</option>
                    ))}
                  </select>
                </Field>
                <Field label="付款金額" required>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    required
                  />
                </Field>
                <Field label="付款日期" required>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    required
                  />
                </Field>
                <Field label="入數方式" required>
                  <select value={paymentMethod} onChange={(e) => { const next = e.target.value; setPaymentMethod(next); setPaymentAccount(accountOptions(next)[0] ?? ""); }}>
                    <option value="fps">FPS</option>
                    <option value="transfer">銀行轉賬</option>
                    <option value="cash">現金</option>
                    <option value="cheque">支票</option>
                    <option value="na">N/A</option>
                  </select>
                </Field>
                <Field label="入數戶口" required>
                  <select value={paymentAccount} onChange={(e) => setPaymentAccount(e.target.value)} disabled={accountOptions(paymentMethod).length === 0}>
                    {accountOptions(paymentMethod).length === 0 ? <option value="">N/A</option> : accountOptions(paymentMethod).map((account) => <option key={account} value={account}>{account}</option>)}
                  </select>
                </Field>
                <Field label="收款位置">
                  <select value={paymentCustody} onChange={(event) => setPaymentCustody(event.target.value as "company" | "sales")}>
                    <option value="company">公司戶口／公司</option>
                    <option value="sales">Sales 保管</option>
                  </select>
                </Field>
                <Field label="參考資料"><input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} /></Field>
                <Field label="備註"><input value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} /></Field>
                <Field label="上載入數單">
                  {paymentProofFiles.length > 0 && <div className="payment-proof-links">
                    {paymentProofFiles.map((proof, index) => proof.url ? <a key={proof.id} href={proof.url} target="_blank" rel="noreferrer">{proof.filename || `付款證明 ${index + 1}`}</a> : <span key={proof.id}>{proof.filename || `付款證明 ${index + 1}`}</span>)}
                  </div>}
                  <Button type="button" onClick={() => paymentProofInputRef.current?.click()} disabled={proofUploading}><Plus size={16} /> 新增上載</Button>
                  <input
                    ref={paymentProofInputRef}
                    type="file"
                    multiple
                    style={{ display: "none" }}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    disabled={proofUploading}
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      event.target.value = "";
                      if (files.length) void uploadProofFiles(files, "payment");
                    }}
                  />
                  {proofUploading && <small className="muted">上載中…</small>}
                </Field>
              </div>
              <div className="dialog-actions">
                <Button type="button" onClick={() => setPaymentOpen(false)}>取消</Button>
                <Button
                  type="button"
                  onClick={() => registerPayment(null, false)}
                  disabled={paymentSaving || paymentOverTotal || paymentAmountCents <= 0}
                >
                  儲存待核對
                </Button>
                <Button type="submit" variant="primary" disabled={paymentSaving || proofUploading || paymentOverTotal || paymentAmountCents <= 0}>
                  {paymentSaving ? "儲存中…" : "確認收款"}
                </Button>
              </div>
            </form>
          </Dialog>
        )}
      </div>
    </>
  );
}

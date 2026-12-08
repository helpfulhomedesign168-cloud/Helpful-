import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError } from "../api/client";
import { Badge, Button, Empty, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";

const STATUS_LABELS: Record<string, string> = {
  pending: "待處理",
  awaiting_credit_note: "待 Credit Note",
  awaiting_transfer: "待退款",
  completed: "已完成",
};

type CancellationRow = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  reason: string;
  status: string;
  refundAmountCents: number;
  deductionsCents: number;
  createdAt: string;
  updatedAt: string;
};

type CancellationDetail = {
  case: {
    id: string;
    invoiceId: string;
    reason: string;
    status: string;
    refundAmountCents: number;
    deductionsCents: number;
    refundReason: string | null;
    bankName: string | null;
    bankAccountName: string | null;
    bankAccountNumber: string | null;
    transferReference: string | null;
    creditNoteFileId: string | null;
    signedCreditNoteFileId: string | null;
    transferProofFileId: string | null;
    commissionReversals: Array<{ actorName?: string; amount?: number; amountCents?: number }>;
    createdAt: string;
    updatedAt: string;
  };
  invoice: { id: string; number: string; totalCents: number; validPaidCents: number; status: string };
  customer: { name: string; phone: string; address: string | null; district: string | null };
  creditNote: { id: string; filename: string; url: string | null } | null;
  signedCreditNote: { id: string; filename: string; url: string | null } | null;
  transferProof: { id: string; filename: string; url: string | null } | null;
};

export function LiveCancellationCases() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<CancellationRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    apiRequest<CancellationRow[]>("/cancellation-cases", accessToken)
      .then(setRows)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取退款個案。"))
      .finally(() => setLoading(false));
  }, [accessToken]);
  return (
    <>
      <PageHead title="退款" />
      <div className="list-panel">
        {loading ? <p className="muted">正在讀取退款個案…</p> : error ? <Empty title="未能讀取退款個案" description={error} /> : rows.length === 0 ? <Empty title="暫無退款個案" description="在 live Invoice detail 按「退款」建立個案。" /> : (
          <div className="table-scroll"><table className="invoice-list-table live-work-table"><thead><tr><th>個案</th><th>Invoice</th><th>客戶</th><th>原因</th><th>退款</th><th>狀態</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="invoice-clickable-row" onClick={() => nav(`/cancellation-cases/${row.id}`)}><td><strong>{row.id.slice(0, 8)}</strong><small>{row.createdAt.slice(0, 10)}</small></td><td>{row.invoiceNumber}</td><td>{row.customerName}<small>{row.customerPhone}</small></td><td>{row.reason}</td><td>{money(row.refundAmountCents / 100)}</td><td><Badge>{STATUS_LABELS[row.status] ?? row.status}</Badge></td></tr>)}</tbody></table></div>
        )}
      </div>
    </>
  );
}

export function LiveCancellationDetail() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState<CancellationDetail | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({ status: "pending", refundAmount: "", deductions: "", refundReason: "", bankName: "", bankAccountName: "", bankAccountNumber: "", transferReference: "" });
  const [uploading, setUploading] = useState("");
  const [completing, setCompleting] = useState(false);

  async function load(preserveForm = false) {
    try {
      const detail = await apiRequest<CancellationDetail>(`/cancellation-cases/${id}`, accessToken);
      setData(detail);
      setForm((previous) => preserveForm
        ? { ...previous, status: detail.case.status }
        : {
            status: detail.case.status,
            refundAmount: String(detail.case.refundAmountCents / 100),
            deductions: String(detail.case.deductionsCents / 100),
            refundReason: detail.case.refundReason ?? "",
            bankName: detail.case.bankName ?? "",
            bankAccountName: detail.case.bankAccountName ?? "",
            bankAccountNumber: detail.case.bankAccountNumber ?? "",
            transferReference: detail.case.transferReference ?? "",
          });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能讀取退款個案。");
    }
  }
  useEffect(() => { void load(); }, [accessToken, id]);

  function payload() {
    return {
      status: form.status,
      refundAmountCents: Math.round((Number(form.refundAmount) || 0) * 100),
      deductionsCents: Math.round((Number(form.deductions) || 0) * 100),
      refundReason: form.refundReason || null,
      bankName: form.bankName || null,
      bankAccountName: form.bankAccountName || null,
      bankAccountNumber: form.bankAccountNumber || null,
      transferReference: form.transferReference || null,
    };
  }

  async function persist() {
    await apiRequest(`/cancellation-cases/${id}`, accessToken, {
      method: "PATCH",
      body: JSON.stringify(payload()),
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await persist();
      await load();
      setNotice("退款個案已更新。");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能更新退款個案。");
    } finally {
      setSaving(false);
    }
  }

  async function upload(kind: "credit_note" | "signed_credit_note" | "transfer_proof", file: File) {
    setUploading(kind);
    setError("");
    try {
      const body = new FormData();
      body.append("kind", kind);
      body.append("file", file);
      await apiUpload(`/cancellation-cases/${id}/proofs`, accessToken, body);
      await load(true);
    } catch (e) { setError(e instanceof ApiError ? e.message : "文件上載失敗。"); }
    finally { setUploading(""); }
  }
  async function reopenRefund() {
    if (!confirm("重開此退款個案？Invoice 會保持 refunded，完成後可再更新退款資料。")) return;
    setCompleting(true);
    setError("");
    try {
      await apiRequest(`/cancellation-cases/${id}/reopen`, accessToken, { method: "POST" });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能重開退款個案。");
    } finally {
      setCompleting(false);
    }
  }

  async function completeRefund() {
    if (!data) return;
    const missing: string[] = [];
    if ((Number(form.refundAmount) || 0) <= 0) missing.push("退款金額");
    if (!form.bankName.trim()) missing.push("銀行名稱");
    if (!form.bankAccountName.trim()) missing.push("戶名");
    if (!form.bankAccountNumber.trim()) missing.push("戶口號碼");
    if (!data.case.creditNoteFileId) missing.push("Credit Note");
    if (!data.case.signedCreditNoteFileId) missing.push("已簽 Credit Note");
    if (!data.case.transferProofFileId) missing.push("轉帳證明");
    if (missing.length) {
      setError(`完成退款前仍欠缺：${missing.join("、")}。`);
      return;
    }
    setCompleting(true); setError("");
    try {
      // Persist the visible form first; otherwise the completion endpoint reads stale DB values.
      await persist();
      await apiRequest(`/cancellation-cases/${id}/complete`, accessToken, { method: "POST" });
      await load(); setNotice("退款已完成，退款報表會顯示此記錄。");
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能完成退款。"); }
    finally { setCompleting(false); }
  }
  const formRefundCents = Math.round((Number(form.refundAmount) || 0) * 100);
  const readyToTransfer = Boolean(data) && formRefundCents > 0 && Boolean(form.bankName.trim()) && Boolean(form.bankAccountName.trim()) && Boolean(form.bankAccountNumber.trim()) && Boolean(data?.case.creditNoteFileId) && Boolean(data?.case.signedCreditNoteFileId) && Boolean(data?.case.transferProofFileId);

  if (error && !data) return <Empty title="未能讀取退款個案" description={error} />;
  if (!data) return <p className="muted">正在讀取退款個案…</p>;

  return (
    <>
      <PageHead
        eyebrow={`退款 · ${data.customer.name}`}
        title={data.invoice.number}
        actions={<div className="workorder-head-actions"><Button variant="ghost" onClick={() => nav("/cancellation-cases")} aria-label="返回退款"><ArrowLeft size={18} /> 返回退款</Button><Badge strong={data.case.status === "completed"}>{STATUS_LABELS[data.case.status] ?? data.case.status}</Badge></div>}
      />
      <div className="list-panel">
        <div className="invoice-summary-grid">
          <div><span>客戶</span><strong>{data.customer.name}</strong><small>{data.customer.phone}</small></div>
          <div><span>Invoice 總額</span><strong>{money(data.invoice.totalCents / 100)}</strong></div>
          <div><span>已收金額</span><strong>{money(data.invoice.validPaidCents / 100)}</strong></div>
          <div><span>退款金額</span><strong>{money((data.case.refundAmountCents ?? 0) / 100)}</strong><small>{STATUS_LABELS[data.case.status] ?? data.case.status}</small></div>
        </div>
        <p className="muted">退款原因：{data.case.reason}</p>
        <form onSubmit={save}>
          <div className="form-grid two">
            <Field label="狀態">{data.case.status === "completed" ? <input value="已完成" disabled /> : <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{Object.entries(STATUS_LABELS).filter(([value]) => value !== "completed").map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</Field>
            <Field label="退款金額"><input type="number" min="0" step="0.01" value={form.refundAmount} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, refundAmount: e.target.value })} /></Field>
            <Field label="扣減金額"><input type="number" min="0" step="0.01" value={form.deductions} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, deductions: e.target.value })} /></Field>
            <Field label="退款原因"><input value={form.refundReason} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, refundReason: e.target.value })} /></Field>
            <Field label="銀行"><input value={form.bankName} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, bankName: e.target.value })} /></Field>
            <Field label="戶口名稱"><input value={form.bankAccountName} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })} /></Field>
            <Field label="戶口號碼"><input value={form.bankAccountNumber} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} /></Field>
            <Field label="轉帳參考"><input value={form.transferReference} disabled={data.case.status === "completed"} onChange={(e) => setForm({ ...form, transferReference: e.target.value })} /></Field>
          </div>
          <h2 className="section-title">文件</h2>
          <div className="form-grid three">
            {([["credit_note", "Credit Note", data.creditNote], ["signed_credit_note", "已簽 Credit Note", data.signedCreditNote], ["transfer_proof", "轉帳證明", data.transferProof]] as const).map(([kind, label, file]) => <Field key={kind} label={label}>{file?.url ? <a href={file.url} target="_blank" rel="noreferrer">{file.filename}</a> : <span className="muted">未上載</span>}<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={Boolean(uploading) || data.case.status === "completed"} onChange={(e) => { const selected = e.target.files?.[0]; if (selected) void upload(kind, selected); e.target.value = ""; }} /></Field>)}
          </div>
          {(data.case.commissionReversals ?? []).length > 0 && <><h2 className="section-title">{data.case.status === "completed" ? "佣金扣回" : "上次完成時的佣金扣回（歷史）"}</h2><div className="table-scroll"><table className="invoice-list-table live-work-table"><thead><tr><th>同事</th><th>金額</th></tr></thead><tbody>{data.case.commissionReversals.map((item, index) => <tr key={index}><td>{item.actorName || "—"}</td><td>{money(item.amountCents !== undefined ? item.amountCents / 100 : Number(item.amount) || 0)}</td></tr>)}</tbody></table></div></>}
          {notice && <p className="muted">{notice}</p>}
          {data.case.status !== "completed" && !readyToTransfer && <p className="field-hint">完成退款前：填寫退款金額、銀行資料，並上載三份文件。填好後可直接按「完成退款」，系統會先儲存表單。</p>}
          <div className="dialog-actions live-form-actions"><Button type="submit" variant="primary" disabled={saving || data.case.status === "completed"}>{saving ? "儲存中…" : "儲存退款個案"}</Button>{data.case.status !== "completed" ? <Button type="button" variant="danger" disabled={!readyToTransfer || completing} onClick={() => void completeRefund()}>{completing ? "處理中…" : "完成退款"}</Button> : <Button type="button" variant="secondary" disabled={completing} onClick={() => void reopenRefund()}>{completing ? "處理中…" : "重開個案"}</Button>}</div>
        </form>
      </div>
    </>
  );
}

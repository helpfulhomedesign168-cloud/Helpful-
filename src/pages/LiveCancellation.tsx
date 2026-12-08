import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Upload } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError } from "../api/client";
import { Badge, Button, Empty, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";

const STATUS_LABELS: Record<string, string> = {
  pending: "待處理",
  awaiting_credit_note: "待客人簽 Credit Note",
  awaiting_transfer: "待轉帳",
  completed: "已完成",
};

const HK_BANKS = [
  "滙豐銀行 HSBC",
  "恒生銀行 Hang Seng Bank",
  "中國銀行（香港）Bank of China (HK)",
  "渣打銀行 Standard Chartered",
  "東亞銀行 Bank of East Asia",
  "花旗銀行 Citibank",
  "星展銀行 DBS",
  "富邦銀行 Fubon Bank",
  "招商永隆銀行 CMB Wing Lung Bank",
  "工銀亞洲 ICBC (Asia)",
  "Mox Bank",
  "ZA Bank",
  "WeLab Bank",
  "其他 Other",
];

type CancellationRow = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  validPaidCents: number;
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

function ProofUpload({
  label,
  file,
  busy,
  disabled,
  onSelect,
}: {
  label: string;
  file: { filename: string; url: string | null } | null;
  busy: boolean;
  disabled: boolean;
  onSelect: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field label={label}>
      <div className="upload-field">
        {file ? (
          <div className="attachment-name">
            <FileText size={18} />
            {file.url ? <a href={file.url} target="_blank" rel="noreferrer">{file.filename}</a> : <span>{file.filename}</span>}
          </div>
        ) : <span className="muted">未上載</span>}
        <input
          ref={input}
          type="file"
          hidden
          accept="image/jpeg,image/png,image/webp,application/pdf"
          disabled={disabled || busy}
          onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) onSelect(selected);
            event.target.value = "";
          }}
        />
        <Button type="button" variant="secondary" disabled={disabled || busy} onClick={() => input.current?.click()}>
          <Upload size={17} /> {busy ? "上載中…" : file ? "更換文件" : "選擇檔案"}
        </Button>
      </div>
    </Field>
  );
}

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
      <PageHead eyebrow="會計 · 退款管理" title="退款" description="由 Invoice detail 建立退款個案；pending 個案會保留在退款報表。" />
      <div className="list-panel cancellation-list">
        {loading ? <p className="muted">正在讀取退款個案…</p> : error ? <Empty title="未能讀取退款個案" description={error} /> : rows.length === 0 ? <Empty title="暫無退款個案" description="在 Invoice detail 按「退款」建立個案。" /> : (
          <div className="table-scroll"><table className="cancellation-table">
            <thead><tr><th>Invoice</th><th>客戶</th><th>原因</th><th className="numeric">已收</th><th className="numeric">退款</th><th className="numeric">扣減</th><th>狀態</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id} className="invoice-clickable-row" onClick={() => nav(`/cancellation-cases/${row.id}`)}>
              <td><strong>{row.invoiceNumber}</strong><small>{row.createdAt.slice(0, 10)}</small></td>
              <td>{row.customerName}<small>{row.customerPhone}</small></td>
              <td className="cancellation-reason">{row.reason}</td>
              <td className="numeric">{money(row.validPaidCents / 100)}</td>
              <td className="numeric">{money(row.refundAmountCents / 100)}</td>
              <td className="numeric">{money(row.deductionsCents / 100)}</td>
              <td><Badge strong={row.status === "completed"}>{STATUS_LABELS[row.status] ?? row.status}</Badge></td>
            </tr>)}</tbody>
          </table></div>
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
  const [form, setForm] = useState({ refundAmount: "", bankName: "", bankAccountName: "", bankAccountNumber: "", transferReference: "" });
  const [uploading, setUploading] = useState("");
  const [completing, setCompleting] = useState(false);

  async function load(preserveForm = false) {
    try {
      const detail = await apiRequest<CancellationDetail>(`/cancellation-cases/${id}`, accessToken);
      setData(detail);
      setForm((previous) => preserveForm
        ? previous
        : {
            refundAmount: detail.case.refundAmountCents ? String(detail.case.refundAmountCents / 100) : "",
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

  const paidCents = data?.invoice.validPaidCents ?? 0;
  const refundCents = Math.round((Number(form.refundAmount) || 0) * 100);
  const deductionsCents = Math.max(0, paidCents - refundCents);
  const completed = data?.case.status === "completed";
  const canComplete = Boolean(data) && refundCents > 0 && refundCents <= paidCents && Boolean(form.bankName.trim()) && Boolean(form.bankAccountName.trim()) && Boolean(form.bankAccountNumber.trim()) && Boolean(data?.case.creditNoteFileId) && Boolean(data?.case.signedCreditNoteFileId) && Boolean(data?.case.transferProofFileId);

  function payload() {
    return {
      refundAmountCents: refundCents,
      deductionsCents,
      bankName: form.bankName || null,
      bankAccountName: form.bankAccountName || null,
      bankAccountNumber: form.bankAccountNumber || null,
      transferReference: form.transferReference || null,
    };
  }

  async function persist() {
    await apiRequest(`/cancellation-cases/${id}`, accessToken, { method: "PATCH", body: JSON.stringify(payload()) });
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
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "文件上載失敗。");
    } finally {
      setUploading("");
    }
  }

  async function reopenRefund() {
    if (!confirm("重開此退款個案？完成後可再更新退款資料。")) return;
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
    if (refundCents <= 0) missing.push("退款金額");
    if (!form.bankName.trim()) missing.push("銀行");
    if (!form.bankAccountName.trim()) missing.push("戶口名稱");
    if (!form.bankAccountNumber.trim()) missing.push("戶口號碼");
    if (!data.case.creditNoteFileId) missing.push("Credit Note");
    if (!data.case.signedCreditNoteFileId) missing.push("已簽 Credit Note");
    if (!data.case.transferProofFileId) missing.push("轉帳證明");
    if (missing.length) {
      setError(`完成退款前仍欠缺：${missing.join("、")}。`);
      return;
    }
    setCompleting(true);
    setError("");
    try {
      await persist();
      await apiRequest(`/cancellation-cases/${id}/complete`, accessToken, { method: "POST" });
      await load();
      setNotice("退款已完成，退款報表會顯示此記錄。");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能完成退款。");
    } finally {
      setCompleting(false);
    }
  }

  if (error && !data) return <Empty title="未能讀取退款個案" description={error} />;
  if (!data) return <p className="muted">正在讀取退款個案…</p>;

  const bankOptions = form.bankName && !HK_BANKS.includes(form.bankName)
    ? [form.bankName, ...HK_BANKS]
    : HK_BANKS;

  return (
    <>
      <PageHead
        eyebrow={`退款 · ${data.customer.name}`}
        title={data.invoice.number}
        actions={<div className="workorder-head-actions"><Button variant="ghost" onClick={() => nav("/cancellation-cases")} aria-label="返回退款"><ArrowLeft size={18} /> 返回退款</Button><Badge strong={completed}>{STATUS_LABELS[data.case.status] ?? data.case.status}</Badge></div>}
      />
      <div className="section">
        <div className="cancellation-summary">
          <div><span>客戶</span><strong>{data.customer.name}</strong><small>{data.customer.phone}</small></div>
          <div><span>Invoice 總額</span><strong>{money(data.invoice.totalCents / 100)}</strong></div>
          <div><span>已收金額</span><strong>{money(paidCents / 100)}</strong></div>
          <div><span>退款金額</span><strong>{money((completed ? data.case.refundAmountCents : refundCents) / 100)}</strong><small>{completed ? "已完成退款" : "未完成"}</small></div>
        </div>
        <p className="muted">退款原因：{data.case.reason}</p>
        <form onSubmit={save}>
          <h2 className="section-title">退款資料</h2>
          <div className="form-grid two">
            <Field label="退款金額" required hint="實際退回客人的現金。不可超過已收金額。">
              <input type="number" min="0" max={paidCents / 100} step="0.01" value={form.refundAmount} disabled={completed} onChange={(e) => setForm({ ...form, refundAmount: e.target.value })} />
            </Field>
            <div className="refund-calculation">
              <div><span>已收金額</span><strong>{money(paidCents / 100)}</strong></div>
              <div><span>公司保留（扣減）</span><strong>{money((completed ? data.case.deductionsCents : deductionsCents) / 100)}</strong></div>
              <small>退款金額 + 公司保留 = 已收金額。扣減不是額外退款。</small>
            </div>
          </div>

          <h2 className="section-title">銀行資料</h2>
          <div className="form-grid two">
            <Field label="銀行" required hint="只會選擇銀行名稱，不會自動取得客人戶口。">
              <select value={form.bankName} disabled={completed} onChange={(e) => setForm({ ...form, bankName: e.target.value })}>
                <option value="">請選擇銀行</option>
                {bankOptions.map((bank) => <option key={bank} value={bank}>{bank}</option>)}
              </select>
            </Field>
            <Field label="戶口名稱" required hint="必須與銀行戶口一致；不會自動填入。">
              <input value={form.bankAccountName} disabled={completed} onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })} />
            </Field>
            <Field label="戶口號碼" required hint="只供退款使用，不會向客人顯示。">
              <input value={form.bankAccountNumber} disabled={completed} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
            </Field>
            <Field label="轉帳參考" hint="銀行交易編號或轉帳備註，用於日後對帳；可留空。">
              <input value={form.transferReference} disabled={completed} onChange={(e) => setForm({ ...form, transferReference: e.target.value })} placeholder="例如：REF-20261208-001" />
            </Field>
          </div>

          <h2 className="section-title">文件</h2>
          <div className="form-grid three">
            <ProofUpload label="Credit Note" file={data.creditNote} busy={uploading === "credit_note"} disabled={completed} onSelect={(file) => void upload("credit_note", file)} />
            <ProofUpload label="已簽 Credit Note" file={data.signedCreditNote} busy={uploading === "signed_credit_note"} disabled={completed} onSelect={(file) => void upload("signed_credit_note", file)} />
            <ProofUpload label="轉帳證明" file={data.transferProof} busy={uploading === "transfer_proof"} disabled={completed} onSelect={(file) => void upload("transfer_proof", file)} />
          </div>

          {(data.case.commissionReversals ?? []).length > 0 && (
            <>
              <h2 className="section-title">{completed ? "佣金扣回" : "上次完成時的佣金扣回（歷史）"}</h2>
              <div className="table-scroll"><table className="report-table"><thead><tr><th>同事</th><th className="numeric">金額</th></tr></thead><tbody>{data.case.commissionReversals.map((item, index) => <tr key={index}><td>{item.actorName || "—"}</td><td className="numeric">{money(item.amountCents !== undefined ? item.amountCents / 100 : Number(item.amount) || 0)}</td></tr>)}</tbody></table></div>
            </>
          )}

          {notice && <p className="muted">{notice}</p>}
          {!completed && !canComplete && <p className="field-hint">完成退款前：填寫退款金額、銀行資料，並上載三份文件。填好後可直接按「完成退款」，系統會先儲存表單。</p>}
          {error && <p className="auth-error">{error}</p>}
          <div className="dialog-actions live-form-actions">
            {!completed && <Button type="submit" variant="primary" disabled={saving}>{saving ? "儲存中…" : "儲存退款個案"}</Button>}
            {!completed
              ? <Button type="button" variant="danger" disabled={!canComplete || completing} onClick={() => void completeRefund()}>{completing ? "處理中…" : "完成退款"}</Button>
              : <Button type="button" variant="secondary" disabled={completing} onClick={() => void reopenRefund()}>{completing ? "處理中…" : "重開個案"}</Button>}
          </div>
        </form>
      </div>
    </>
  );
}

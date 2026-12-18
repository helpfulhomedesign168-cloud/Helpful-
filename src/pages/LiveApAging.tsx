import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Button, Dialog, Empty, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";

type ApRow = {
  id: string;
  vendorType: "contractor" | "supplier" | "commission" | "other";
  vendorName: string;
  description: string;
  billNumber: string | null;
  billDate: string;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  outstandingCents: number;
  paidAt: string | null;
  paymentReference: string | null;
  notes: string | null;
  ageDays: number;
  bucket: string;
  status: string;
  createdBy: string | null;
  createdAt: string;
};
type ApData = {
  asOf: string;
  timezone: string;
  basedOn: string;
  totalOutstandingCents: number;
  buckets: Array<{ key: string; label: string; count: number; outstandingCents: number }>;
  rows: ApRow[];
};

function todayHkt() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date());
}
function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}
const TYPE_LABELS = { contractor: "師傅費", supplier: "供應商", commission: "佣金", other: "其他" } as const;

export function LiveApAging() {
  const { accessToken } = useAuth();
  const [asOf, setAsOf] = useState(todayHkt);
  const [data, setData] = useState<ApData | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    vendorType: "supplier" as keyof typeof TYPE_LABELS,
    vendorName: "",
    description: "",
    billNumber: "",
    billDate: todayHkt(),
    dueDate: addDays(todayHkt(), 30),
    amount: "",
    notes: "",
  });
  const [payBill, setPayBill] = useState<ApRow | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(todayHkt());
  const [payReference, setPayReference] = useState("");
  const [payError, setPayError] = useState("");
  const [paySaving, setPaySaving] = useState(false);

  useEffect(() => {
    apiRequest<ApData>(`/ap-bills?asOf=${asOf}`, accessToken)
      .then((next) => { setData(next); setError(""); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取 AP aging。"));
  }, [accessToken, asOf, reloadKey]);

  function reload() { setReloadKey((key) => key + 1); }
  async function syncCosts() {
    setSyncing(true); setNotice(""); setError("");
    try {
      const result = await apiRequest<{ createdCount: number }>("/ap-bills/sync-costs", accessToken, { method: "POST" });
      setNotice(result.createdCount > 0 ? `已由工程成本建立 ${result.createdCount} 張應付賬單。` : "工程成本已全部匯入，沒有新增應付賬單。");
      reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能由工程成本匯入。"); }
    finally { setSyncing(false); }
  }
  function openCreate() {
    const day = todayHkt();
    setEditingId("");
    setForm({ vendorType: "supplier", vendorName: "", description: "", billNumber: "", billDate: day, dueDate: addDays(day, 30), amount: "", notes: "" });
    setFormError("");
    setCreateOpen(true);
  }
  function openEdit(row: ApRow) {
    setEditingId(row.id);
    setForm({
      vendorType: row.vendorType,
      vendorName: row.vendorName,
      description: row.description,
      billNumber: row.billNumber ?? "",
      billDate: row.billDate,
      dueDate: row.dueDate,
      amount: String(row.amountCents / 100),
      notes: row.notes ?? "",
    });
    setFormError("");
    setCreateOpen(true);
  }
  function openPayment(row: ApRow) {
    setPayBill(row);
    setPayAmount((row.outstandingCents / 100).toFixed(2));
    setPayDate(todayHkt());
    setPayReference("");
    setPayError("");
  }
  async function createBill(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = Math.round((Number(form.amount) || 0) * 100);
    if (!form.vendorName.trim() || !form.description.trim() || amountCents <= 0) { setFormError("請填寫收款人、說明及有效金額。"); return; }
    setSaving(true); setFormError("");
    try {
      await apiRequest(editingId ? `/ap-bills/${editingId}` : "/ap-bills", accessToken, { method: editingId ? "PATCH" : "POST", body: JSON.stringify({ ...form, vendorName: form.vendorName.trim(), description: form.description.trim(), amountCents }) });
      setCreateOpen(false); reload();
    } catch (e) { setFormError(e instanceof ApiError ? e.message : "未能新增應付賬單。"); }
    finally { setSaving(false); }
  }
  async function submitPayment(event: React.FormEvent) {
    event.preventDefault();
    if (!payBill) return;
    const amountCents = Math.round((Number(payAmount) || 0) * 100);
    if (amountCents <= 0) { setPayError("請輸入付款金額。"); return; }
    setPaySaving(true); setPayError("");
    try {
      await apiRequest(`/ap-bills/${payBill.id}/payments`, accessToken, { method: "POST", body: JSON.stringify({ amountCents, paidAt: payDate, paymentReference: payReference.trim() || null }) });
      setPayBill(null); reload();
    } catch (e) { setPayError(e instanceof ApiError ? e.message : "未能登記付款。"); }
    finally { setPaySaving(false); }
  }
  async function voidBill(row: ApRow) {
    if (!window.confirm(`確認作廢應付賬單「${row.vendorName} · ${row.description}」？`)) return;
    try {
      await apiRequest(`/ap-bills/${row.id}`, accessToken, { method: "DELETE" }); reload();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能作廢應付賬單。"); }
  }

  return <>
    <PageHead title="AP Aging" actions={<div className="section-actions"><Button disabled={syncing} onClick={() => void syncCosts()}>{syncing ? "匯入中…" : "由工程成本匯入"}</Button><Button variant="primary" onClick={openCreate}>新增應付</Button></div>} />
    {notice && <p className="muted">{notice}</p>}
    {error ? <Empty title="未能讀取 AP Aging" description={error} />
      : !data ? <p className="muted">正在讀取 AP Aging…</p>
      : <>
        <div className="business-order-summary five">
          {data.buckets.map((bucket) => <div key={bucket.key}><span>{bucket.label}</span><strong>{money(bucket.outstandingCents / 100)}</strong><small>{bucket.count} 張賬單</small></div>)}
        </div>
        <div className="list-panel business-order-panel">
          <div className="business-order-toolbar">
            <label className="business-order-field">As of<input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} /></label>
            <strong>未付總額：{money(data.totalOutstandingCents / 100)}</strong>
          </div>
          {data.rows.length === 0 ? <Empty title="沒有未付應付賬單" description="可新增師傅費、供應商賬單、佣金或其他應付。" /> : <div className="table-scroll">
            <table className="report-table">
              <thead><tr><th>收款人 / 供應商</th><th>類型</th><th>賬單號</th><th>賬單日期</th><th>到期日</th><th className="numeric">應付金額</th><th className="numeric">已付</th><th className="numeric">未付</th><th className="numeric">逾期</th><th>操作</th></tr></thead>
              <tbody>{data.rows.map((row) => <tr key={row.id}>
                <td><strong>{row.vendorName}</strong><small>{row.description}</small></td>
                <td>{TYPE_LABELS[row.vendorType]}</td>
                <td>{row.billNumber || "—"}</td>
                <td>{row.billDate}</td>
                <td>{row.dueDate}</td>
                <td className="numeric">{money(row.amountCents / 100)}</td>
                <td className="numeric">{money(row.paidCents / 100)}</td>
                <td className="numeric"><strong>{money(row.outstandingCents / 100)}</strong></td>
                <td className="numeric">{row.ageDays < 0 ? `未到期` : `${row.ageDays} 日`}</td>
                <td><div className="invoice-row-actions"><Button onClick={() => openPayment(row)}>付款</Button><Button variant="ghost" onClick={() => openEdit(row)}>編輯</Button><Button variant="ghost" onClick={() => void voidBill(row)}>作廢</Button></div></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </div>
      </>}

    {createOpen && <Dialog title={editingId ? "編輯應付賬單" : "新增應付賬單"} onClose={() => setCreateOpen(false)}>
      <form onSubmit={createBill}>
        {formError && <p className="form-error">{formError}</p>}
        <div className="form-grid two">
          <Field label="類型" required><select value={form.vendorType} onChange={(e) => setForm({ ...form, vendorType: e.target.value as typeof form.vendorType })}><option value="contractor">師傅費</option><option value="supplier">供應商</option><option value="commission">佣金</option><option value="other">其他</option></select></Field>
          <Field label="收款人 / 供應商" required><input required value={form.vendorName} onChange={(e) => setForm({ ...form, vendorName: e.target.value })} /></Field>
          <Field label="賬單號"><input value={form.billNumber} onChange={(e) => setForm({ ...form, billNumber: e.target.value })} /></Field>
          <Field label="應付金額（HKD）" required><input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="賬單日期" required><input required type="date" value={form.billDate} onChange={(e) => setForm({ ...form, billDate: e.target.value })} /></Field>
          <Field label="到期日" required><input required type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
        </div>
        <Field label="說明" required><input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="例如：材料費、師傅尾數、佣金" /></Field>
        <Field label="備註"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="dialog-actions"><Button type="button" onClick={() => setCreateOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={saving}>{saving ? "儲存中…" : editingId ? "儲存修改" : "儲存應付"}</Button></div>
      </form>
    </Dialog>}

    {payBill && <Dialog title="登記付款" onClose={() => setPayBill(null)}>
      <form onSubmit={submitPayment}>
        {payError && <p className="form-error">{payError}</p>}
        <p className="dialog-intro">{payBill.vendorName} · {payBill.description}<br />未付：{money(payBill.outstandingCents / 100)}</p>
        <div className="form-grid two">
          <Field label="付款金額（HKD）" required><input required type="number" min="0.01" step="0.01" max={payBill.outstandingCents / 100} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></Field>
          <Field label="付款日期" required><input required type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field>
        </div>
        <Field label="付款參考"><input value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="例如：FPS / 支票號碼" /></Field>
        <div className="dialog-actions"><Button type="button" onClick={() => setPayBill(null)}>取消</Button><Button type="submit" variant="primary" disabled={paySaving}>{paySaving ? "儲存中…" : "確認付款"}</Button></div>
      </form>
    </Dialog>}
  </>;
}

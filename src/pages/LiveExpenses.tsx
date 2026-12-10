import { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Button, Dialog, Empty, Field, PageHead, Pagination } from "../components/ui";
import { money } from "../domain/types";

type ExpenseCategory = "contractor_fee" | "commission" | "materials" | "other";
type ManualCategory = Exclude<ExpenseCategory, "commission">;
type ExpenseRow = { id: string; category: ExpenseCategory; amountCents: number; paidAt: string; method: string; reference: string | null; notes: string | null; workOrderNumber: string | null; invoiceNumber: string | null; customerName: string | null; contractorName: string | null; supplierName: string | null; commissionPayoutId: string | null; createdByName: string; };
type ExpenseData = { from: string; to: string; page: number; pageSize: number; total: number; totalCents: number; legacyManualCommissionCount: number; excludedLegacyCommissionCents: number; legacyCommissionIncluded: boolean; includeLegacyCommission: boolean; rows: ExpenseRow[]; byCategory: Array<{ category: ExpenseCategory; label: string; count: number; amountCents: number }> };
type WorkOrderOption = { id: string; number: string; invoiceNumber: string; customerName: string };
type ContractorOption = { id: string; name: string };
type SupplierOption = { id: string; name: string };
const CATEGORY_LABELS: Record<ExpenseCategory, string> = { contractor_fee: "師傅工錢", commission: "佣金", materials: "材料", other: "其他" };
const MANUAL_CATEGORY_LABELS: Record<ManualCategory, string> = { contractor_fee: "師傅工錢", materials: "材料", other: "其他" };
const METHOD_LABELS: Record<string, string> = { cash: "現金", fps: "FPS", transfer: "轉賬", cheque: "支票" };
function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()); }

export function LiveExpenses() {
  const { accessToken, user } = useAuth();
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [category, setCategory] = useState<"all" | ExpenseCategory>("all");
  const [data, setData] = useState<ExpenseData | null>(null);
  const [orders, setOrders] = useState<WorkOrderOption[]>([]);
  const [contractors, setContractors] = useState<ContractorOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [page, setPage] = useState(1);
  const [includeLegacyCommission, setIncludeLegacyCommission] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ category: "contractor_fee" as ManualCategory, amount: "", paidAt: today(), method: "transfer", reference: "", workOrderId: "", contractorId: "", supplierId: "", notes: "" });
  const canManage = ["admin", "finance", "finance_supervisor"].includes(user?.role ?? "");

  async function load() {
    setError("");
    try {
      const params = new URLSearchParams({ from, to, page: String(page), pageSize: "50" });
      if (category !== "all") params.set("category", category);
      if (includeLegacyCommission) params.set("includeLegacyCommission", "true");
      setData(await apiRequest<ExpenseData>(`/expenses?${params}`, accessToken));
      setError("");
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能讀取公司支出。"); }
  }
  useEffect(() => { void load(); }, [accessToken, from, to, category, page, includeLegacyCommission]);
  useEffect(() => {
    apiRequest<WorkOrderOption[]>("/work-orders?limit=100", accessToken).then(setOrders).catch(() => setOrders([]));
    apiRequest<ContractorOption[]>("/contractors", accessToken).then(setContractors).catch(() => setContractors([]));
    apiRequest<SupplierOption[]>("/suppliers", accessToken).then(setSuppliers).catch(() => setSuppliers([]));
  }, [accessToken]);

  function startCreate() {
    setFormKey(crypto.randomUUID());
    setOpen(true);
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError("");
    try {
      await apiRequest("/expenses", accessToken, {
        method: "POST",
        headers: { "Idempotency-Key": formKey },
        body: JSON.stringify({
          category: form.category,
          amountCents: Math.round((Number(form.amount) || 0) * 100),
          paidAt: form.paidAt,
          method: form.method,
          reference: form.reference || null,
          workOrderId: form.workOrderId || null,
          contractorId: form.contractorId || null,
          supplierId: form.supplierId || null,
          notes: form.notes || null,
        }),
      });
      setOpen(false);
      setFormKey(crypto.randomUUID());
      setForm({ category: "contractor_fee", amount: "", paidAt: today(), method: "transfer", reference: "", workOrderId: "", contractorId: "", supplierId: "", notes: "" });
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能記錄支出。"); }
    finally { setSaving(false); }
  }

  async function remove(id: string) {
    if (!confirm("作廢此支出紀錄？記錄會保留在 audit，但不再計入現金流。")) return;
    try {
      await apiRequest(`/expenses/${id}`, accessToken, { method: "DELETE" });
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能刪除支出。"); }
  }

  return (
    <>
      <PageHead title="公司支出" actions={canManage ? <Button variant="primary" onClick={startCreate}>記錄支出</Button> : undefined} />
      <div className="accounting-kpis">
        {(data?.byCategory ?? []).map((row) => <div className={`accounting-kpi ${row.category === "commission" ? "net" : ""}`} key={row.category}><span>{row.label}</span><strong>{money(row.amountCents / 100)}</strong></div>)}
      </div>
      <div className="list-panel business-order-panel">
        <div className="business-order-toolbar">
          <label className="business-order-field">由<input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></label>
          <label className="business-order-field">至<input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></label>
          <label className="business-order-field">類別<select value={category} onChange={(e) => { setCategory(e.target.value as "all" | ExpenseCategory); setPage(1); }}><option value="all">全部</option>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="checkbox-label"><input type="checkbox" checked={includeLegacyCommission} onChange={(e) => { setIncludeLegacyCommission(e.target.checked); setPage(1); }} /> 顯示未對數舊佣金</label>
          <button type="button" className="text-button" onClick={() => setCategory("all")}>總支出 {money((data?.totalCents ?? 0) / 100)}</button>
        </div>
        {error && <p className="commission-flash error">{error}</p>}
        {!data?.legacyCommissionIncluded && (data?.legacyManualCommissionCount ?? 0) > 0 && <p className="commission-flash error">已排除 {data?.legacyManualCommissionCount} 筆未對數舊佣金支出，共 {money((data?.excludedLegacyCommissionCents ?? 0) / 100)}；可勾選「顯示未對數舊佣金」對數。</p>}
        {data?.rows.length === 0 ? <Empty title="此期間未有支出" /> : <div className="table-scroll"><table className="report-table">
          <thead><tr><th>付款日期</th><th>類別</th><th>關聯</th><th className="numeric">金額</th><th>方式</th><th>參考</th><th>建立人</th><th /></tr></thead>
          <tbody>{(data?.rows ?? []).map((row) => <tr key={row.id}>
            <td>{row.paidAt}</td><td>{CATEGORY_LABELS[row.category]}</td>
            <td>{row.workOrderNumber ?? row.invoiceNumber ?? (row.commissionPayoutId ? "佣金批次" : "—")}{row.customerName ? <small>{row.customerName}</small> : null}{row.contractorName ? <small>{row.contractorName}</small> : null}{row.supplierName ? <small>{row.supplierName}</small> : null}</td>
            <td className="numeric"><strong>{money(row.amountCents / 100)}</strong></td><td>{METHOD_LABELS[row.method] ?? row.method}</td><td>{row.reference ?? row.notes ?? "—"}</td><td>{row.createdByName}</td>
            <td>{canManage && !row.commissionPayoutId && <Button variant="ghost" onClick={() => void remove(row.id)}>作廢</Button>}{row.commissionPayoutId ? <small>由佣金批次自動產生</small> : null}</td>
          </tr>)}</tbody>
        </table></div>}
        <Pagination page={page} pages={Math.max(1, Math.ceil((data?.total ?? 0) / (data?.pageSize ?? 50)))} total={data?.total ?? 0} onChange={setPage} />
      </div>
      {open && <Dialog title="記錄支出" onClose={() => setOpen(false)}>
        <form onSubmit={create}>
          <div className="form-grid two">
            <Field label="類別" required><select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ManualCategory })}>{Object.entries(MANUAL_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="金額" required><input type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
            <Field label="付款日期" required><input type="date" value={form.paidAt} onChange={(e) => setForm({ ...form, paidAt: e.target.value })} /></Field>
            <Field label="付款方式" required><select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{Object.entries(METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
            <Field label="工程單"><select value={form.workOrderId} onChange={(e) => setForm({ ...form, workOrderId: e.target.value })}><option value="">不關聯工程單</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.number} · {order.customerName}</option>)}</select></Field>
            <Field label="師傅"><select value={form.contractorId} onChange={(e) => setForm({ ...form, contractorId: e.target.value })}><option value="">不指定師傅</option>{contractors.map((contractor) => <option key={contractor.id} value={contractor.id}>{contractor.name}</option>)}</select></Field>
            <Field label="供應商"><select value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">不指定供應商</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></Field>
            <Field label="參考"><input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="轉賬參考／單號" /></Field>
          </div>
          <Field label="備註"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="dialog-actions"><Button type="button" onClick={() => setOpen(false)}>取消</Button><Button type="submit" variant="primary" disabled={saving}>{saving ? "儲存中…" : "儲存支出"}</Button></div>
        </form>
      </Dialog>}
    </>
  );
}

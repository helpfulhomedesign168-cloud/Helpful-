import React, { useEffect, useState } from "react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Dialog, Empty, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";

type WorkOrderRow = { id: string; number: string; customerName?: string };
type InvoiceRow = { id: string; number: string; customerName: string };
type Line = { id: string; name: string; quantity: string; unit: string };
type Row = { id: string; workOrderId: string | null; invoiceId: string | null; invoiceLineId: string | null; orderNumber: string | null; invoiceNumber: string | null; customerName: string | null; salesName: string | null; description: string; quantity: string; unit: string; status: string; priceCents: number | null; catalogServiceId: string | null; notes: string | null; requestedAt: string; respondedAt: string | null; requestedBy: string };
const LABELS: Record<string, string> = { pending: "待審批", approved: "已批", rejected: "已拒絕" };

export function LiveCustomWork() {
  const { accessToken, user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [orders, setOrders] = useState<WorkOrderRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [invoiceId, setInvoiceId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [lineId, setLineId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ workOrderId: "", description: "", quantity: "1", unit: "項" });
  const [responses, setResponses] = useState<Record<string, { price: string; notes: string }>>({});
  const [categories, setCategories] = useState<string[]>([]);
  const [catalogRequest, setCatalogRequest] = useState<Row | null>(null);
  const [catalogForm, setCatalogForm] = useState({ category: "", name: "", details: "" });
  const [catalogSaving, setCatalogSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<"pending" | "answered" | "all">("pending");
  const canRespond = ["cs_supervisor", "admin"].includes(user?.role ?? "");
  const canManageCatalog = ["admin", "admin_staff", "cs_supervisor"].includes(user?.role ?? "");
  const canUseInvoice = ["invoice_clerk", "admin", "admin_staff"].includes(user?.role ?? "");

  async function load() {
    setLoading(true);
    try {
      const requests = apiRequest<Row[]>("/custom-work-requests", accessToken);
      const sources = canUseInvoice
        ? apiRequest<InvoiceRow[]>("/invoices?limit=100", accessToken)
        : apiRequest<WorkOrderRow[]>("/work-orders", accessToken);
      const [requestRows, sourceRows] = await Promise.all([requests, sources]);
      setRows(requestRows);
      if (canUseInvoice) {
        const invoiceRows = sourceRows as InvoiceRow[];
        setInvoices(invoiceRows);
        setInvoiceId((current) => current || invoiceRows[0]?.id || "");
      } else {
        const orderRows = sourceRows as WorkOrderRow[];
        setOrders(orderRows);
        setForm((current) => ({ ...current, workOrderId: current.workOrderId || orderRows[0]?.id || "" }));
      }
      apiRequest<Array<{ name: string }>>("/service-categories", accessToken)
        .then((rows) => setCategories(rows.map((row) => row.name)))
        .catch(() => setCategories([]));
      setError("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能讀取自訂工程。");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [accessToken]);
  useEffect(() => {
    if (!canUseInvoice || !invoiceId) { setLines([]); setLineId(""); return; }
    apiRequest<{ lines: Line[] }>(`/invoices/${invoiceId}`, accessToken)
      .then((detail) => {
        setLines(detail.lines);
        setLineId(detail.lines[0]?.id ?? "");
        if (detail.lines[0]) setForm((current) => ({ ...current, description: detail.lines[0].name, unit: detail.lines[0].unit }));
      })
      .catch(() => setLines([]));
  }, [accessToken, invoiceId, canUseInvoice]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create"); setError("");
    try {
      await apiRequest("/custom-work-requests", accessToken, {
        method: "POST",
        body: JSON.stringify(canUseInvoice
          ? { invoiceId, invoiceLineId: lineId || undefined, description: form.description, quantity: Number(form.quantity) || 1, unit: form.unit }
          : { workOrderId: form.workOrderId, description: form.description, quantity: Number(form.quantity) || 1, unit: form.unit }),
      });
      setForm((current) => ({ ...current, description: "", quantity: "1", unit: "項" }));
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能新增自訂工程。");
    } finally { setBusy(""); }
  }
  async function respond(row: Row, status: "approved" | "rejected") {
    setBusy(row.id); setError("");
    try {
      const response = responses[row.id] ?? { price: "", notes: "" };
      await apiRequest(`/custom-work-requests/${row.id}/respond`, accessToken, {
        method: "PATCH",
        body: JSON.stringify({ status, priceCents: status === "approved" ? Math.round((Number(response.price) || 0) * 100) : undefined, notes: response.notes || null }),
      });
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能處理自訂工程。"); }
    finally { setBusy(""); }
  }

  async function addToCatalog(event: React.FormEvent) {
    event.preventDefault();
    if (!catalogRequest) return;
    setCatalogSaving(true); setError(""); setNotice("");
    try {
      await apiRequest(`/custom-work-requests/${catalogRequest.id}/catalog`, accessToken, {
        method: "POST",
        body: JSON.stringify(catalogForm),
      });
      setCatalogRequest(null);
      setCatalogForm({ category: "", name: "", details: "" });
      setNotice("自訂工程已加入價目表。");
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : "未能加入價目表。"); }
    finally { setCatalogSaving(false); }
  }

  const pending = rows.filter((row) => row.status === "pending");
  const answered = rows.filter((row) => row.status === "approved" || row.status === "rejected");
  const visible = filter === "pending" ? pending : filter === "answered" ? answered : rows;
  return (
    <>
      <PageHead eyebrow={canRespond ? "工程部 · 出街報價" : "開單員 · 自訂工程"} title="自訂工程請示" />
      {loading ? <p className="muted">正在讀取自訂工程…</p> : error ? <Empty title="未能讀取自訂工程" description={error} /> : canRespond ? (
        <div className="list-panel custom-request-panel">
          <div className="custom-request-tabs" role="tablist">
            {([["pending", `待回覆 ${pending.length}`], ["answered", `已回答 ${answered.length}`], ["all", `全部 ${rows.length}`]] as Array<["pending" | "answered" | "all", string]>).map(([value, label]) => (
              <button key={value} role="tab" aria-selected={filter === value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
          {notice && <p className="muted">{notice}</p>}
          {visible.length === 0 ? <Empty title={filter === "pending" ? "暫時沒有待回覆的自訂工程" : filter === "answered" ? "暫時沒有已回答的自訂工程" : "暫時沒有自訂工程請示"} /> : (
            <div className="table-scroll"><table className="custom-request-table"><thead><tr><th>狀態</th><th>自訂工程</th><th>客戶／Sales</th><th>數量</th><th>要求日期</th><th className="numeric">工程部報價</th></tr></thead><tbody>
              {visible.map((row) => {
                const response = responses[row.id] ?? { price: "", notes: "" };
                return <tr key={row.id} className={row.status === "pending" ? "request-pending" : ""}>
                  <td><Badge strong={row.status === "pending"}>{LABELS[row.status] ?? row.status}</Badge></td>
                  <td><strong>{row.description}</strong><small>{row.invoiceNumber || row.orderNumber || "—"}</small></td>
                  <td>{row.customerName || "—"}<small>{row.salesName || "—"}</small></td>
                  <td>{row.quantity} {row.unit}</td>
                  <td>{row.requestedAt.slice(0, 10)}</td>
                  <td>
                    {row.status === "pending" ? <div className="request-price-entry"><input aria-label={`${row.description}工程部報價`} type="number" min="0" step="0.01" placeholder="報價" value={response.price} onChange={(e) => setResponses({ ...responses, [row.id]: { ...response, price: e.target.value } })} /><Button variant="primary" disabled={busy === row.id || row.requestedBy === user?.id} title={row.requestedBy === user?.id ? "不可以批核自己提交的申請" : undefined} onClick={() => void respond(row, "approved")}>回覆</Button><Button variant="ghost" disabled={busy === row.id} onClick={() => void respond(row, "rejected")}>拒絕</Button></div> : row.status === "approved" ? <div className="request-price-entry"><span className="request-answered-price">{row.priceCents !== null ? money(row.priceCents / 100) : "—"}</span>{!row.catalogServiceId && canManageCatalog && <Button variant="primary" onClick={() => { setCatalogRequest(row); setCatalogForm({ category: categories[0] ?? "", name: row.description, details: "" }); }}>加入價目表</Button>}{row.catalogServiceId && <small>已加入價目表</small>}</div> : <span className="muted">—</span>}
                  </td>
                </tr>;
              })}
            </tbody></table></div>
          )}
        </div>
      ) : (
        <div className="list-panel custom-request-panel">
          <div className="custom-request-create">
            <div className="custom-request-create-head"><div><h2>新增自訂工程</h2><p>提交後由工程部報價；批核價會加入 Invoice 或另開後加單。</p></div><Badge>待提交</Badge></div>
            {((canUseInvoice && invoices.length === 0) || (!canUseInvoice && orders.length === 0)) ? (
              <Empty title={canUseInvoice ? "尚未有 Invoice" : "尚未有工程單"} description={canUseInvoice ? "請先建立一張 Invoice，再回來提交自訂工程。" : "請先建立或獲派工程單，再回來提交自訂工程。"} />
            ) : (
            <form onSubmit={create} className="custom-request-form">
              <div className="form-grid two">
                {canUseInvoice ? <>
                  <Field label="來源 Invoice" required><select value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} required><option value="">請選擇 Invoice</option>{invoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.number} · {invoice.customerName}</option>)}</select></Field>
                  <Field label="Invoice 項目"><select value={lineId} onChange={(e) => { const line = lines.find((item) => item.id === e.target.value); setLineId(e.target.value); if (line) setForm((current) => ({ ...current, description: line.name, unit: line.unit })); }}><option value="">請選擇項目</option>{lines.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}</select></Field>
                </> : <Field label="來源工程單" required><select value={form.workOrderId} onChange={(e) => setForm({ ...form, workOrderId: e.target.value })} required><option value="">請選擇工程單</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.number}</option>)}</select></Field>}
                <Field label="工程描述" required><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="例如：廚房加造吊櫃" required /></Field>
                <Field label="數量" required><input type="number" min="0.01" step="0.01" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required /></Field>
                <Field label="單位" required><input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="項 / 呎 / 套" required /></Field>
              </div>
              <div className="custom-request-actions"><Button type="submit" variant="primary" disabled={busy === "create" || (canUseInvoice ? !invoiceId : !orders.length)}>{busy === "create" ? "提交中…" : "提交自訂工程"}</Button></div>
            </form>
            )}
          </div>
          <div className="custom-request-history">
            <div className="custom-request-history-head"><div><h2>我的申請紀錄</h2><p>已提交的自訂工程及工程部回覆。</p></div></div>
            {notice && <p className="muted">{notice}</p>}
            {rows.length === 0 ? <Empty title="暫無自訂工程申請" description="提交後會顯示在這裡。" /> : (
              <div className="table-scroll"><table className="custom-request-table"><thead><tr><th>狀態</th><th>自訂工程</th><th>客戶／來源</th><th>數量</th><th>要求日期</th><th className="numeric">工程部報價</th></tr></thead><tbody>
                {rows.map((row) => <tr key={row.id}><td><Badge strong={row.status === "approved"}>{LABELS[row.status] ?? row.status}</Badge></td><td><strong>{row.description}</strong><small>{row.invoiceNumber || row.orderNumber || "—"}</small></td><td>{row.customerName || "—"}<small>{row.salesName || "—"}</small></td><td>{row.quantity} {row.unit}</td><td>{row.requestedAt.slice(0, 10)}</td><td className="numeric">{row.priceCents !== null ? money(row.priceCents / 100) : "待報價"}</td></tr>)}
              </tbody></table></div>
            )}
          </div>
        </div>
      )}
      {catalogRequest && <Dialog title="加入工程價目表" onClose={() => setCatalogRequest(null)}>
        <form onSubmit={addToCatalog}>
          <div className="form-grid two">
            <Field label="工程分類" required><select value={catalogForm.category} onChange={(e) => setCatalogForm({ ...catalogForm, category: e.target.value })} required>{categories.map((category) => <option key={category}>{category}</option>)}</select></Field>
            <Field label="工程名稱" required><input value={catalogForm.name} onChange={(e) => setCatalogForm({ ...catalogForm, name: e.target.value })} required /></Field>
          </div>
          <Field label="工程詳細"><textarea value={catalogForm.details} onChange={(e) => setCatalogForm({ ...catalogForm, details: e.target.value })} /></Field>
          <p className="muted">價錢：{catalogRequest.priceCents !== null ? money(catalogRequest.priceCents / 100) : "—"}（跟自訂工程批核價）</p>
          <div className="dialog-actions"><Button type="button" onClick={() => setCatalogRequest(null)}>取消</Button><Button type="submit" variant="primary" disabled={catalogSaving}>{catalogSaving ? "建立中…" : "加入價目表"}</Button></div>
        </form>
      </Dialog>}
    </>
  );
}

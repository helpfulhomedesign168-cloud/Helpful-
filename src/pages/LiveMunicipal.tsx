import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Eye } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, ApiError } from "../api/client";
import { Badge, Button, Empty, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import type { InvoiceDetailData } from "../api/client";
import { formatQuantity } from "../invoiceLayout";

type MunicipalRow = {
  id: string;
  number: string;
  status: string;
  createdAt: string;
  invoiceId: string;
  invoiceNumber: string;
  grantApplicationNumber: string | null;
  grantApprovedAmountCents: number | null;
  totalCents: number;
  validPaidCents: number;
  principalOrderId: string | null;
  principalOrderNumber: string | null;
  customerName: string;
  customerPhone: string;
};

type MunicipalDetail = Omit<MunicipalRow, "invoiceId" | "invoiceNumber" | "principalOrderId" | "principalOrderNumber" | "customerName" | "customerPhone"> & {
  invoice: {
    id: string;
    number: string;
    categories: string[];
    totalCents: number;
    validPaidCents: number;
    notes: string | null;
    grantApplicationNumber: string | null;
    grantApprovedAmountCents: number | null;
  };
  principal: { id: string; number: string; status: string } | null;
  customer: { name: string; phone: string; address: string | null; district: string | null };
  principalLines: Array<{ id: string; name: string; position: string | null; quantity: string; unit: string; unitPriceCents: number; amountCents: number; productStyleText: string | null }>;
  lines: { id: string; sourceLineId: string | null; name: string; description: string | null; position: string | null; measure: string | null; length: string | null; width: string | null; dimensionUnit: string | null; quantity: string; unit: string; unitPriceCents: number; amountCents: number; productStyleText: string | null }[];
};

export function LiveMunicipalOrders() {
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [rows, setRows] = useState<MunicipalRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<MunicipalRow[]>("/municipal-orders", accessToken)
      .then((data) => { if (!cancelled) setRows(data); })
      .catch((e) => { if (!cancelled) setError(e instanceof ApiError ? e.message : "未能讀取市建單。"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accessToken]);

  return (
    <>
      <PageHead title="市建單" />
      <div className="list-panel">
        {loading ? <p className="muted">正在讀取市建單…</p> : error ? (
          <Empty title="未能讀取市建單" description={error} />
        ) : rows.length === 0 ? (
          <Empty title="暫無市建單" description="8萬資助 Invoice 收足 50% 後會自動建立市建單。" />
        ) : (
          <div className="table-scroll">
            <table className="invoice-list-table live-work-table">
              <thead><tr><th>市建單</th><th>正單</th><th>Invoice</th><th>客戶</th><th>申請編號</th><th>批核金額</th><th /></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="invoice-clickable-row" onClick={() => nav(`/municipal-orders/${row.id}`)}>
                    <td><strong>{row.number}</strong></td>
                    <td>{row.principalOrderNumber || "未出工程單"}</td>
                    <td>{row.invoiceNumber}</td>
                    <td><strong>{row.customerName}</strong><small>{row.customerPhone}</small></td>
                    <td>{row.grantApplicationNumber || "待批核"}</td>
                    <td>{row.grantApprovedAmountCents ? money(row.grantApprovedAmountCents / 100) : "—"}</td>
                    <td><Button variant="ghost" onClick={(event) => { event.stopPropagation(); nav(`/municipal-orders/${row.id}`); }}>查看</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export function LiveMunicipalOrderDetail() {
  const { id = "" } = useParams();
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [order, setOrder] = useState<MunicipalDetail | null>(null);
  const [lines, setLines] = useState<MunicipalDetail["lines"]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [invoiceNote, setInvoiceNote] = useState("");
  const [invoiceData, setInvoiceData] = useState<InvoiceDetailData | null>(null);
  const [salesName, setSalesName] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [team, setTeam] = useState<"" | "A" | "B" | "C">("");
  const [isAdditional, setIsAdditional] = useState(false);
  const [reason, setReason] = useState("修改市建單");
  const [categories, setCategories] = useState<string[]>([]);
  const [grantApplicationNumber, setGrantApplicationNumber] = useState("");
  const [grantApprovedAmount, setGrantApprovedAmount] = useState("");
  const [invoiceDiscount, setInvoiceDiscount] = useState("");
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [customerForm, setCustomerForm] = useState({ name: "", phone: "", whatsapp: "", address: "", district: "" });
  const canEdit = ["invoice_clerk", "admin"].includes(user?.role ?? "");

  useEffect(() => {
    if (!accessToken) return;
    apiRequest<MunicipalDetail>(`/municipal-orders/${id}`, accessToken)
      .then(async (data) => {
        setOrder(data);
        setLines(data.lines);
        setInvoiceNote(data.invoice.notes ?? "");
        const invoice = await apiRequest<InvoiceDetailData>(`/invoices/${data.invoice.id}`, accessToken);
        setInvoiceData(invoice);
        setSalesName(invoice.salesName ?? "");
        setSupervisorName(invoice.supervisorName ?? "");
        setTeam((invoice.team as "" | "A" | "B" | "C") ?? "");
        setIsAdditional(Boolean(invoice.isAdditional));
        setCategories(invoice.categories);
        setGrantApplicationNumber(invoice.grantApplicationNumber ?? "");
        setGrantApprovedAmount(invoice.grantApprovedAmountCents ? String(invoice.grantApprovedAmountCents / 100) : "");
        setInvoiceDiscount(invoice.discountCents ? String(invoice.discountCents / 100) : "");
        setCustomerForm({
          name: invoice.customer.name,
          phone: invoice.customer.phone,
          whatsapp: invoice.customer.whatsapp ?? "",
          address: invoice.customer.address ?? "",
          district: invoice.customer.district ?? "",
        });
        const staff = await apiRequest<Array<{ id: string; name: string; role: string }>>("/staff?roles=sales,supervisor,head", accessToken).catch(() => []);
        setStaffOptions(staff);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取市建單。"));
  }, [accessToken, id]);

  function updateLine(lineId: string, patch: Partial<MunicipalDetail["lines"][number]>) {
    setLines((current) => current.map((line) => {
      if (line.id !== lineId) return line;
      const next = { ...line, ...patch };
      if (patch.quantity !== undefined || patch.unitPriceCents !== undefined) {
        next.amountCents = Math.round((Number(next.quantity) || 0) * next.unitPriceCents);
      }
      return next;
    }));
  }

  async function save() {
    if (!order || !invoiceData || !canEdit) return;
    if (reason.trim().length < 3) { setError("請填寫修改原因。"); return; }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const linesPayload = lines.map((line) => {
        const invoiceLine = invoiceData.lines.find((item) => item.id === line.sourceLineId);
        const quantity = Number(line.quantity) || 0;
        const computed = Math.round(quantity * line.unitPriceCents);
        return {
          serviceId: invoiceLine?.serviceId ?? undefined,
          name: line.name,
          position: line.position || undefined,
          quantity,
          unit: line.unit || "項",
          unitPriceCents: line.unitPriceCents,
          amountCents: line.amountCents,
          ...(line.amountCents !== computed ? { manualAmountCents: line.amountCents, manualAmountReason: "市建單" } : {}),
          notes: line.description || undefined,
          productStyleText: line.productStyleText || undefined,
          commissionExcludedForSales: invoiceLine?.commissionExcludedForSales,
        };
      });
      const plan = invoiceData.paymentStatus?.installments.map((stage) => ({ label: stage.label, percentage: stage.percentage }));
      await apiRequest(`/invoices/${order.invoice.id}/amendments`, accessToken, {
        method: "POST",
        body: JSON.stringify({
          date: invoiceData.createdAt.slice(0, 10),
          salesName,
          supervisorName,
          team: team || null,
          isAdditional,
          parentInvoiceId: invoiceData.parentInvoiceId ?? null,
          categories,
          discountCents: Math.round((Number(invoiceDiscount) || 0) * 100),
          notes: invoiceNote.trim() || null,
          paymentPlan: plan,
          expectedVersion: invoiceData.currentVersion,
          discountRate: Number(invoiceData.discountRate ?? 1),
          grant: categories.includes("grant-80k") ? {
            applicationNumber: grantApplicationNumber || undefined,
            approvedAmountCents: Number(grantApprovedAmount) > 0 ? Math.round(Number(grantApprovedAmount) * 100) : undefined,
          } : undefined,
          customer: {
            name: customerForm.name,
            phone: customerForm.phone,
            whatsapp: customerForm.whatsapp || undefined,
            address: customerForm.address || undefined,
            district: customerForm.district || undefined,
          },
          lines: linesPayload,
          reason: reason.trim(),
        }),
      });
      const [refreshedOrder, refreshedInvoice] = await Promise.all([
        apiRequest<MunicipalDetail>(`/municipal-orders/${id}`, accessToken),
        apiRequest<InvoiceDetailData>(`/invoices/${order.invoice.id}`, accessToken),
      ]);
      setOrder(refreshedOrder);
      setLines(refreshedOrder.lines);
      setInvoiceData(refreshedInvoice);
      setInvoiceNote(refreshedInvoice.notes ?? "");
      setNotice("市建單已更新。");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能更新市建單。");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <Empty title="未能讀取市建單" description={error} />;
  if (!order) return <p className="muted">正在讀取市建單…</p>;

  return (
    <>
      <div className="page-head">
        <div>
          <button className="icon-button" onClick={() => nav("/municipal-orders")} aria-label="返回市建單"><ArrowLeft size={20} /></button>
          <p className="eyebrow">市建單 · Live API</p>
          <h1>{order.number}</h1>
        </div>
        <div className="invoice-document-actions">
          <Badge strong>{order.status}</Badge>
          <Button onClick={() => nav(`/documents/municipal/${id}`)}><Eye size={18} /> 預覽</Button>
          <Button disabled={exporting} onClick={async () => {
            setExporting(true);
            try {
              const invoice = await apiRequest<InvoiceDetailData>(`/invoices/${order.invoice.id}`, accessToken);
              await exportLiveInvoiceExcel(invoice, {
                title: "Quotation",
                showCategories: false,
                showPaymentPlan: false,
                number: order.number,
                filenamePrefix: "好幫手_報價單",
              });
            } catch (error) { setError(error instanceof Error ? error.message : "匯出失敗。"); } finally { setExporting(false); }
          }}><Download size={18} /> {exporting ? "匯出中…" : "匯出"}</Button>
        </div>
      </div>
      <form className="list-panel live-invoice-edit" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>銷售資料</h2><p>更新 Sales、主管、Team、單種及 8萬資料；會同步正單。</p></div><Badge>{isAdditional ? "後加單" : "正式單"}</Badge></div>
          <div className="form-grid three">
            <Field label="Sales">
              <select value={salesName} disabled={!canEdit} onChange={(event) => setSalesName(event.target.value)}>
                <option value="">請選擇 Sales</option>
                {salesName && !staffOptions.some((item) => item.role === "sales" && item.name === salesName) && <option value={salesName}>{salesName}（現有）</option>}
                {staffOptions.filter((item) => item.role === "sales").map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Sales主管">
              <select value={supervisorName} disabled={!canEdit} onChange={(event) => setSupervisorName(event.target.value)}>
                <option value="">請選擇 Sales主管</option>
                {supervisorName && !staffOptions.some((item) => ["supervisor", "head"].includes(item.role) && item.name === supervisorName) && <option value={supervisorName}>{supervisorName}（現有）</option>}
                {staffOptions.filter((item) => ["supervisor", "head"].includes(item.role)).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Team"><select value={team} disabled={!canEdit} onChange={(event) => setTeam(event.target.value as "" | "A" | "B" | "C")}><option value="">未指定</option><option value="A">Team A</option><option value="B">Team B</option><option value="C">Team C</option></select></Field>
          </div>
          <div className="form-grid two">
            <Field label="單類"><label className="checkbox-label"><input type="checkbox" checked={isAdditional} disabled={!canEdit} onChange={(event) => setIsAdditional(event.target.checked)} /> 後加單</label></Field>
            <Field label="修改原因" required><input value={reason} readOnly={!canEdit} onChange={(event) => setReason(event.target.value)} placeholder="例如：客戶加項" /></Field>
          </div>
          <Field label="單種">
            <div className="order-category-chips">
              {[["self-pay", "自費"], ["grant-80k", "8萬資助"], ["group-buy", "團購"]].map(([key, label]) => <button type="button" key={key} className={categories.includes(key) ? "selected" : ""} disabled={!canEdit} onClick={() => setCategories((current) => current.includes(key) ? (current.length === 1 ? current : current.filter((item) => item !== key)) : [...current, key])}>{label}</button>)}
            </div>
          </Field>
          {categories.includes("grant-80k") && <div className="form-grid two"><Field label="8萬申請編號"><input value={grantApplicationNumber} readOnly={!canEdit} onChange={(event) => setGrantApplicationNumber(event.target.value)} /></Field><Field label="批核金額"><input type="number" min="0" step="0.01" value={grantApprovedAmount} readOnly={!canEdit} onChange={(event) => setGrantApprovedAmount(event.target.value)} /></Field></div>}
          <Field label="總價折扣（HKD，選填）"><input type="number" min="0" step="0.01" value={invoiceDiscount} readOnly={!canEdit} onChange={(event) => setInvoiceDiscount(event.target.value)} placeholder="0.00" /></Field>
          <Field label="備註（選填）"><textarea rows={2} maxLength={1000} value={invoiceNote} readOnly={!canEdit} onChange={(event) => setInvoiceNote(event.target.value)} placeholder="輸入會顯示在 Invoice 的備註" /></Field>
        </section>

        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>市建單資料</h2><p>8萬資助申請用報價單；不影響 Invoice、會計及正單。</p></div><Badge>{order.status === "active" ? "生效中" : order.status}</Badge></div>
          <div className="form-grid three">
            <Field label="市建單號碼"><input value={order.number} readOnly /></Field>
            <Field label="Invoice"><input value={order.invoice.number} readOnly /></Field>
            <Field label="正單工程單"><input value={order.principal?.number ?? "未出工程單"} readOnly /></Field>
          </div>
          <div className="form-grid three">
            <Field label="Invoice 總額"><input value={money(order.invoice.totalCents / 100)} readOnly /></Field>
            <Field label="Invoice 狀態"><input value={order.invoice.validPaidCents > 0 ? "已收款" : "未收款"} readOnly /></Field>
            <Field label="市建單狀態"><input value={order.status} readOnly /></Field>
          </div>
        </section>

        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>客戶資料</h2><p>客戶聯絡及工程地址；會同步正單。</p></div></div>
          <div className="form-grid two">
            <Field label="客戶姓名"><input value={customerForm.name} readOnly={!canEdit} onChange={(event) => setCustomerForm((current) => ({ ...current, name: event.target.value }))} /></Field>
            <Field label="聯絡電話"><input value={customerForm.phone} readOnly={!canEdit} onChange={(event) => setCustomerForm((current) => ({ ...current, phone: event.target.value }))} /></Field>
            <Field label="WhatsApp"><input value={customerForm.whatsapp} readOnly={!canEdit} onChange={(event) => setCustomerForm((current) => ({ ...current, whatsapp: event.target.value }))} /></Field>
            <Field label="地區"><input value={customerForm.district} readOnly={!canEdit} onChange={(event) => setCustomerForm((current) => ({ ...current, district: event.target.value }))} /></Field>
            <Field label="工程地址"><input value={customerForm.address} readOnly={!canEdit} onChange={(event) => setCustomerForm((current) => ({ ...current, address: event.target.value }))} /></Field>
          </div>
        </section>

        <section className="live-edit-section">
          <div className="live-edit-section-head">
            <div><h2>工程項目</h2><p>可調整市建單項目、數量及單價；只影響此報價單。</p></div>
            {canEdit && <Button type="button" onClick={() => setLines((current) => [...current, { id: crypto.randomUUID(), sourceLineId: null, name: "", description: null, position: "", measure: null, length: null, width: null, dimensionUnit: "呎", quantity: "1", unit: "項", unitPriceCents: 0, amountCents: 0, productStyleText: null }])}><span aria-hidden>＋</span> 新增項目</Button>}
          </div>
          <div className="table-scroll">
            <table className="invoice-list-table live-line-table">
              <thead><tr><th>項目</th><th>位置</th><th>數量</th><th>單位</th><th>單價</th><th className="numeric">金額</th>{canEdit && <th />}</tr></thead>
              <tbody>
                {lines.map((line) => {
                  const amount = Math.round((Number(line.quantity) || 0) * line.unitPriceCents);
                  return (
                    <tr key={line.id}>
                      <td>{canEdit ? <input value={line.name} onChange={(event) => updateLine(line.id, { name: event.target.value })} /> : line.name}</td>
                      <td>{canEdit ? <input value={line.position ?? ""} onChange={(event) => updateLine(line.id, { position: event.target.value })} /> : (line.position || "—")}</td>
                      <td>{canEdit ? <input type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => updateLine(line.id, { quantity: event.target.value })} /> : formatQuantity(line.quantity)}</td>
                      <td>{canEdit ? <input value={line.unit} onChange={(event) => updateLine(line.id, { unit: event.target.value })} /> : line.unit}</td>
                      <td>{canEdit ? <input type="number" min="0" step="0.01" value={line.unitPriceCents / 100} onChange={(event) => updateLine(line.id, { unitPriceCents: Math.round((Number(event.target.value) || 0) * 100) })} /> : money(line.unitPriceCents / 100)}</td>
                      <td className="numeric">{money(amount / 100)}</td>
                      {canEdit && <td><button type="button" className="icon-button" aria-label="移除項目" onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))}><span aria-hidden>×</span></button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>正單工程項目</h2><p>只作參考，不會修改 Invoice。</p></div></div>
          <div className="table-scroll">
            <table className="municipal-principal-table">
              <thead><tr><th>工程項目</th><th>位置</th><th>數量</th><th>產品款式</th></tr></thead>
              <tbody>{order.principalLines.map((line) => <tr key={line.id}><td><strong>{line.name}</strong></td><td>{line.position || "—"}</td><td>{line.quantity} {line.unit}</td><td>{line.productStyleText || "—"}</td></tr>)}</tbody>
            </table>
          </div>
        </section>

        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="muted">{notice}</p>}
        <div className="live-edit-actions">
          <Button type="button" onClick={() => nav("/municipal-orders")}>取消</Button>
          {canEdit && <Button type="submit" variant="primary" disabled={saving}>{saving ? "儲存中…" : "儲存報價單"}</Button>}
        </div>
      </form>
    </>
  );
}

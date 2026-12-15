import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Eye } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, ApiError, type ApiPayment } from "../api/client";
import { Badge, Button, Empty, Field, PageHead, Pagination, usePagination } from "../components/ui";
import { money } from "../domain/types";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import { municipalExportInvoice } from "../municipalDocument";
import { depositPaymentFromPayments, formatQuantity } from "../invoiceLayout";
import { documentFilename } from "../documentFilename";

type MunicipalRow = {
  id: string;
  number: string;
  status: string;
  sent: boolean;
  sentDate: string | null;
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
  customerAddress: string | null;
  customerDistrict: string | null;
};

type MunicipalDetail = Omit<MunicipalRow, "invoiceId" | "invoiceNumber" | "principalOrderId" | "principalOrderNumber" | "customerName" | "customerPhone"> & {
  discountCents: number;
  notes: string | null;
  salesName: string | null;
  supervisorName: string | null;
  team: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  customerAddress: string | null;
  customerDistrict: string | null;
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
  const [sentSavingId, setSentSavingId] = useState("");
  const [sentDrafts, setSentDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    apiRequest<MunicipalRow[]>("/municipal-orders", accessToken)
      .then((data) => { if (!cancelled) setRows(data); })
      .catch((e) => { if (!cancelled) setError(e instanceof ApiError ? e.message : "未能讀取市建單。"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accessToken]);

  async function confirmSent(row: MunicipalRow) {
    const sentDate = sentDrafts[row.id] ?? row.sentDate ?? "";
    if (!sentDate) return;
    setSentSavingId(row.id);
    setError("");
    try {
      await apiRequest(`/municipal-orders/${row.id}`, accessToken, {
        method: "PATCH",
        body: JSON.stringify({ sentDate }),
      });
      setRows((current) => current.map((item) => item.id === row.id ? { ...item, sent: true, sentDate } : item));
      setSentDrafts((current) => { const next = { ...current }; delete next[row.id]; return next; });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "未能更新寄出日期。");
    } finally {
      setSentSavingId("");
    }
  }

  const pager = usePagination(rows, "", 10);
  const sentRows = rows
    .filter((row) => Boolean(row.sentDate))
    .sort((a, b) => (a.sentDate ?? "").localeCompare(b.sentDate ?? ""));
  const timelinePager = usePagination(sentRows, "", 10);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const utcDay = (date: string) => { const [y, m, d] = date.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const addDays = (date: string, days: number) => { const value = new Date(utcDay(date) + days * 86400000); return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`; };


  return (
    <>
      <PageHead title="市建單" />
      <div className="list-panel">
        {loading ? <p className="muted">正在讀取市建單…</p> : error ? (
          <Empty title="未能讀取市建單" description={error} />
        ) : rows.length === 0 ? (
          <Empty title="暫無市建單" description="8萬資助 Invoice 會建立市建單。" />
        ) : (
          <>
            <div className="table-scroll">
              <table className="invoice-list-table live-work-table">
                <thead><tr><th>市建單</th><th>正單</th><th>Invoice</th><th>客戶</th><th>申請編號</th><th>批核金額</th><th>寄出</th><th /></tr></thead>
                <tbody>
                  {pager.items.map((row) => (
                    <tr key={row.id} className="invoice-clickable-row" onClick={() => nav(`/municipal-orders/${row.id}`)}>
                      <td><strong>{row.number}</strong></td>
                      <td>{row.principalOrderNumber || "未出工程單"}</td>
                      <td>{row.invoiceNumber}</td>
                      <td><strong>{row.customerName}</strong><small>{row.customerAddress || row.customerDistrict || "—"}</small></td>
                      <td>{row.grantApplicationNumber || "待批核"}</td>
                      <td>{row.grantApprovedAmountCents ? money(row.grantApprovedAmountCents / 100) : "—"}</td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <div className="municipal-sent-control">
                          <input
                            type="date"
                            aria-label={`寄出日期 ${row.number}`}
                            value={sentDrafts[row.id] ?? row.sentDate ?? ""}
                            disabled={sentSavingId === row.id}
                            onChange={(event) => setSentDrafts((current) => ({ ...current, [row.id]: event.target.value }))}
                          />
                          <Button
                            type="button"
                            disabled={sentSavingId === row.id || !(sentDrafts[row.id] ?? row.sentDate ?? "")}
                            onClick={() => void confirmSent(row)}
                          >
                            {sentSavingId === row.id ? "儲存中…" : "確認"}
                          </Button>
                          <small className={row.sentDate ? "municipal-sent-state sent" : "municipal-sent-state"}>{row.sentDate ? `已寄出 ${row.sentDate}` : "未寄出"}</small>
                        </div>
                      </td>
                      <td><Button variant="ghost" onClick={(event) => { event.stopPropagation(); nav(`/municipal-orders/${row.id}`); }}>查看</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={pager.page} pages={pager.pages} total={pager.total} onChange={pager.setPage} />
          </>
        )}
      </div>
      {!loading && rows.length > 0 && (
        <div className="list-panel municipal-timeline-panel">
          <h2 className="section-title">寄出後 45 日時間表</h2>
          {sentRows.length === 0 ? <p className="muted">尚未有已寄出的市建單。</p> : (
            <>
              <div className="table-scroll">
                <table className="invoice-list-table live-work-table municipal-timeline-table">
                  <thead><tr><th>市建單</th><th>客戶</th><th>寄出</th><th>到期</th><th>狀態</th><th>45 日進度</th></tr></thead>
                  <tbody>
                    {timelinePager.items.map((row) => {
                      const elapsed = Math.floor((utcDay(today) - utcDay(row.sentDate!)) / 86400000);
                      const clamped = Math.max(0, Math.min(45, elapsed));
                      const remaining = 45 - elapsed;
                      const due = addDays(row.sentDate!, 45);
                      const missing = !row.grantApplicationNumber || !row.grantApprovedAmountCents;
                      return (
                        <tr key={row.id}>
                          <td><strong>{row.number}</strong></td>
                          <td>{row.customerName}</td>
                          <td>{row.sentDate}</td>
                          <td>{due}</td>
                          <td className={remaining < 0 ? "timeline-overdue" : ""}>{remaining < 0 ? `已逾期 ${Math.abs(remaining)} 日` : remaining === 0 ? "今日到期" : `剩餘 ${remaining} 日`}</td>
                          <td>
                            <div className="municipal-compact-track" role="progressbar" aria-valuemin={0} aria-valuemax={45} aria-valuenow={clamped}>
                              <div className={remaining < 0 ? "municipal-timeline-fill overdue" : "municipal-timeline-fill"} style={{ width: `${(clamped / 45) * 100}%` }} />
                            </div>
                            <small className={elapsed >= 45 && missing ? "municipal-deadline-inline" : "municipal-timeline-caption"}>{elapsed >= 45 && missing ? "已到 45 日，請填妥申請編號和批核金額。" : missing ? "申請編號／批核金額：未填妥" : "申請編號／批核金額：已填妥"}</small>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination page={timelinePager.page} pages={timelinePager.pages} total={timelinePager.total} onChange={timelinePager.setPage} />
            </>
          )}
        </div>
      )}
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
  const [salesName, setSalesName] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [team, setTeam] = useState<"" | "A" | "B" | "C">("");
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
        setInvoiceNote(data.notes ?? "");
        setInvoiceDiscount(data.discountCents ? String(data.discountCents / 100) : "");
        setSalesName(data.salesName ?? "");
        setSupervisorName(data.supervisorName ?? "");
        setTeam((data.team as "" | "A" | "B" | "C") ?? "");
        setCustomerForm({
          name: data.customerName ?? data.customer.name,
          phone: data.customerPhone ?? data.customer.phone,
          whatsapp: data.customerWhatsapp ?? "",
          address: data.customerAddress ?? data.customer.address ?? "",
          district: data.customerDistrict ?? data.customer.district ?? "",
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
    if (!order || !canEdit) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/municipal-orders/${id}`, accessToken, {
        method: "PATCH",
        body: JSON.stringify({
          notes: invoiceNote.trim() || null,
          discountCents: Math.round((Number(invoiceDiscount) || 0) * 100),
          salesName: salesName || null,
          supervisorName: supervisorName || null,
          team: team || null,
          customerName: customerForm.name,
          customerPhone: customerForm.phone,
          customerWhatsapp: customerForm.whatsapp || null,
          customerAddress: customerForm.address || null,
          customerDistrict: customerForm.district || null,
          lines: lines.map((line) => ({
            sourceLineId: line.sourceLineId || undefined,
            name: line.name,
            description: line.description || undefined,
            position: line.position || undefined,
            measure: line.measure || undefined,
            length: line.length === null || line.length === "" ? undefined : Number(line.length),
            width: line.width === null || line.width === "" ? undefined : Number(line.width),
            dimensionUnit: line.dimensionUnit || undefined,
            quantity: Number(line.quantity) || 0,
            unit: line.unit,
            unitPriceCents: line.unitPriceCents,
            amountCents: line.amountCents,
            productStyleText: line.productStyleText || undefined,
          })),
        }),
      });
      const refreshed = await apiRequest<MunicipalDetail>(`/municipal-orders/${id}`, accessToken);
      setOrder(refreshed);
      setLines(refreshed.lines);
      setInvoiceNote(refreshed.notes ?? "");
      setInvoiceDiscount(refreshed.discountCents ? String(refreshed.discountCents / 100) : "");
      setSalesName(refreshed.salesName ?? "");
      setSupervisorName(refreshed.supervisorName ?? "");
      setTeam((refreshed.team as "" | "A" | "B" | "C") ?? "");
      setCustomerForm({
        name: refreshed.customerName ?? refreshed.customer.name,
        phone: refreshed.customerPhone ?? refreshed.customer.phone,
        whatsapp: refreshed.customerWhatsapp ?? "",
        address: refreshed.customerAddress ?? refreshed.customer.address ?? "",
        district: refreshed.customerDistrict ?? refreshed.customer.district ?? "",
      });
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
              const payments = await apiRequest<ApiPayment[]>(`/invoices/${order.invoice.id}/payments`, accessToken).catch(() => []);
              await exportLiveInvoiceExcel(municipalExportInvoice(order), {
                title: "Quotation",
                showCategories: false,
                showPaymentPlan: false,
                number: order.number,
                filename: documentFilename(order.number, order.customerAddress || order.customerDistrict),
                contactPhone: "+852 6111 5338",
                depositPayment: depositPaymentFromPayments(payments),
              });
            } catch (error) { setError(error instanceof Error ? error.message : "匯出失敗。"); } finally { setExporting(false); }
          }}><Download size={18} /> {exporting ? "匯出中…" : "匯出"}</Button>
        </div>
      </div>
      <form className="list-panel live-invoice-edit" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>銷售資料</h2><p>只更新市建單，不會修改正單。</p></div><Badge>市建單</Badge></div>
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
            <Field label="市建單總額"><input value={money(Math.max(0, lines.reduce((sum, line) => sum + line.amountCents, 0) - Math.round((Number(invoiceDiscount) || 0) * 100)) / 100)} readOnly /></Field>
            <Field label="Invoice 總額（參考）"><input value={money(order.invoice.totalCents / 100)} readOnly /></Field>
            <Field label="Invoice 狀態"><input value={order.invoice.validPaidCents > 0 ? "已收款" : "未收款"} readOnly /></Field>
            <Field label="市建單狀態"><input value={order.status} readOnly /></Field>
          </div>
        </section>

        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>客戶資料</h2><p>只更新市建單，不會修改正單。</p></div></div>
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
                      <td className="numeric">{money(line.amountCents / 100)}</td>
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

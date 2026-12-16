import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../auth";
import {
  apiRequest,
  ApiError,
  type InvoiceDetailData,
} from "../api/client";
import { Badge, Button, Dialog, Field, PageHead } from "../components/ui";
import { money } from "../domain/types";

const MANUAL_PRICE_REASONS = ["Sale報唔啱價", "環境影響加價", "其他", "免費"] as const;

const CATEGORY_OPTIONS = [
  ["self-pay", "自費"],
  ["grant-80k", "8萬資助"],
  ["group-buy", "團購"],
] as const;

type StaffOption = { id: string; name: string; role: string; team?: string | null };
type ServiceOption = { id: string; code: string; name: string; category: string; unit: string; priceCents: number; measure?: string; metadata?: { details?: string; notes?: string } | null };

const INVOICE_EDIT_REASONS = [
  "開單時打錯了",
  "Sale/客人要更改",
  "Sale寫單寫得太衰，誤會了",
  "公司要求要改",
  "唔好理，總知就係要改",
] as const;

type EditLine = {
  notes?: string;
  productStyleText?: string | null;
  manualAmountCents?: number;
  manualReason?: string;
  showReasonOnInvoice?: boolean;
  autoCreateService?: boolean;
  commissionExcludedForSales?: boolean;
  key: string;
  name: string;
  position: string;
  quantity: string;
  unit: string;
  measure?: string | null;
  length?: string;
  width?: string;
  dimensionUnit?: "呎" | "寸";
  unitPrice: string;
};

function hktDateValue(value: string | Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function LiveInvoiceEdit() {
  const { id = "" } = useParams();
  const { accessToken, user } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [salesName, setSalesName] = useState("");
  const [supervisorName, setSupervisorName] = useState("");
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [invoiceDiscount, setInvoiceDiscount] = useState("");
  const [invoiceNote, setInvoiceNote] = useState("");
  const [freeForm, setFreeForm] = useState({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
  const [serviceSearch, setServiceSearch] = useState("");
  const [serviceCategory, setServiceCategory] = useState("全部");
  const [manualLineIndex, setManualLineIndex] = useState<number | null>(null);
  const [manualLineValue, setManualLineValue] = useState("");
  const [manualLineReasonType, setManualLineReasonType] = useState("");
  const [manualLineReasonOther, setManualLineReasonOther] = useState("");
  const [manualShowReason, setManualShowReason] = useState(false);
  const [team, setTeam] = useState<"" | "A" | "B" | "C">("");
  const [isAdditional, setIsAdditional] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [grantApplicationNumber, setGrantApplicationNumber] = useState("");
  const [grantApprovedAmount, setGrantApprovedAmount] = useState("");
  const [customer, setCustomer] = useState({
    name: "",
    phone: "",
    whatsapp: "",
    contactName: "",
    contactPhone: "",
    address: "",
    district: "",
  });
  const [lines, setLines] = useState<EditLine[]>([]);
  const [invoiceDate, setInvoiceDate] = useState("");
  const [handwrittenNumber, setHandwrittenNumber] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken)
      .then((data) => {
        if (cancelled) return;
        setInvoice(data);
        setInvoiceDate(data.invoiceDate ?? data.createdAt.slice(0, 10));
        setHandwrittenNumber(data.handwrittenNumber ?? "");
        setInvoiceDiscount(data.discountCents ? String(data.discountCents / 100) : "");
        setInvoiceNote(data.notes ?? "");
        setSalesName(data.salesName ?? "");
        setSupervisorName(data.supervisorName ?? "");
        setTeam((data.team as "" | "A" | "B" | "C") ?? "");
        setIsAdditional(Boolean(data.isAdditional));
        setCategories(data.categories);
        setGrantApplicationNumber(data.grantApplicationNumber ?? "");
        setGrantApprovedAmount(
          data.grantApprovedAmountCents
            ? String(data.grantApprovedAmountCents / 100)
            : "",
        );
        setCustomer({
          name: data.customer.name,
          phone: data.customer.phone,
          whatsapp: data.customer.whatsapp ?? "",
          contactName: data.customer.contactName ?? "",
          contactPhone: data.customer.contactPhone ?? "",
          address: data.customer.address ?? "",
          district: data.customer.district ?? "",
        });
        setLines(
          data.lines.map((line) => ({
            key: line.id,
            name: line.name,
            position: line.position ?? "",
            productStyleText: line.productStyleText ?? null,
            quantity: String(Number(line.quantity)),
            measure: line.measure ?? null,
            length: line.length == null ? "" : String(line.length),
            width: line.width == null ? "" : String(line.width),
            dimensionUnit: line.dimensionUnit ?? "寸",
            unit: line.unit,
            unitPrice: String(line.unitPriceCents / 100),
            manualAmountCents: (line.priceAdjustmentCents ?? 0) !== 0 ? line.amountCents : undefined,
            manualReason: line.priceAdjustmentReason ?? undefined,
            showReasonOnInvoice: line.showReasonOnInvoice ?? false,
            autoCreateService: line.autoCreateService ?? false,
            commissionExcludedForSales: line.commissionExcludedForSales ?? false,
            notes: line.notes ?? undefined,
          })),
        );
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof ApiError ? e.message : "未能讀取發票。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, id]);

  const lineTotalCents = lines.reduce(
    (sum, line) =>
      sum +
      (line.manualAmountCents ?? Math.round((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) * 100)),
    0,
  );
  const invoiceDiscountCents = Math.max(0, Math.round((Number(invoiceDiscount) || 0) * 100));
  const totalCents = Math.max(0, lineTotalCents - invoiceDiscountCents);
  const discountPercent = lineTotalCents > 0 ? Math.max(0, Math.min(100, (totalCents / lineTotalCents) * 100)) : 100;
  const discountPercentLabel = `${discountPercent.toFixed(1).replace(/\.0$/, "")}%`;
  const discountCommissionWarning = lineTotalCents > 0 && invoiceDiscountCents > 0 && invoiceDiscountCents / lineTotalCents >= 0.05;
  const manualLineReason = manualLineReasonType === "其他" ? manualLineReasonOther.trim() : manualLineReasonType;

  function toggleCategory(value: string) {
    setCategories((current) =>
      current.includes(value)
        ? current.length === 1
          ? current
          : current.filter((item) => item !== value)
        : [...current, value],
    );
  }

  function updateLine(key: string, patch: Partial<EditLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  useEffect(() => {
    if (!accessToken) return;
    apiRequest<ServiceOption[]>("/services", accessToken)
      .then(setServices)
      .catch(() => setServices([]));
  }, [accessToken]);

  const serviceCategories = ["全部", ...new Set(services.map((service) => service.category))];
  const filteredServices = services.filter((service) =>
    (serviceCategory === "全部" || service.category === serviceCategory) &&
    `${service.name}${service.code}`.includes(serviceSearch),
  );

  function addService(service: ServiceOption) {
    setLines((current) => [...current, {
      key: crypto.randomUUID(),
      name: service.name,
      position: "",
      quantity: "1",
      measure: service.measure ?? null,
      length: "",
      width: "",
      dimensionUnit: "寸",
      unit: service.unit,
      unitPrice: String(service.priceCents / 100),
      productStyleText: null,
    }]);
    setPickerOpen(false);
    setServiceSearch("");
    setServiceCategory("全部");
  }

  function addFreeLine() {
    const name = freeForm.name.trim();
    const quantity = Number(freeForm.quantity) || 1;
    const amount = Number(freeForm.price) || 0;
    if (!name || quantity <= 0 || amount <= 0) return;
    setLines((current) => [...current, {
      key: crypto.randomUUID(),
      name,
      position: "",
      quantity: String(quantity),
      unit: freeForm.unit.trim() || "項",
      unitPrice: String(amount / quantity),
      manualAmountCents: Math.round(amount * 100),
      manualReason: "自由項目",
      autoCreateService: true,
      notes: freeForm.notes.trim(),
      productStyleText: null,
    }]);
    setFreeForm({ name: "", quantity: "1", unit: "項", price: "", notes: "" });
    setPickerOpen(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!invoice || !accessToken) return;
    if (!reason.trim()) {
      setError("請選擇修改原因。");
      return;
    }
    if (lines.length === 0 || lines.some((line) => !line.name.trim())) {
      setError("請填寫所有工程項目名稱。");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const existingStages = invoice.paymentStatus?.installments ?? [];
      const existingPlanTotal = existingStages.reduce((sum, stage) => sum + stage.amountCents, 0);
      const planPayload = existingPlanTotal === totalCents
        ? existingStages.map((stage) => ({ label: stage.label, amountCents: stage.amountCents }))
        : existingStages.map((stage) => ({ label: stage.label, percentage: stage.percentage }));
      const updated = await apiRequest<InvoiceDetailData>(
        `/invoices/${id}/amendments`,
        accessToken,
        {
          method: "POST",
          body: JSON.stringify({
            date: invoiceDate || invoice.createdAt.slice(0, 10) || todayLocal(),
            salesName: salesName.trim() || undefined,
            supervisorName: supervisorName.trim() || undefined,
            team: team || null,
            isAdditional,
            parentInvoiceId: invoice.parentInvoiceId ?? null,
            categories,
            discountCents: invoiceDiscountCents,
            notes: invoiceNote.trim() || undefined,
            handwrittenNumber: handwrittenNumber.trim() || undefined,
            paymentPlan: planPayload,
            expectedVersion: invoice.currentVersion,
            discountRate: Number(invoice.discountRate ?? 1),
            grant: categories.includes("grant-80k")
              ? {
                  applicationNumber: grantApplicationNumber.trim() || undefined,
                  approvedAmountCents:
                    Number(grantApprovedAmount) > 0
                      ? Math.round(Number(grantApprovedAmount) * 100)
                      : undefined,
                }
              : undefined,
            customer: {
              name: customer.name,
              phone: customer.phone,
              whatsapp: customer.whatsapp || undefined,
              contactName: customer.contactName || undefined,
              contactPhone: customer.contactPhone || undefined,
              address: customer.address || undefined,
              district: customer.district || undefined,
            },
            lines: lines.map((line) => ({
              name: line.name.trim(),
              position: line.position.trim() || undefined,
              productStyleText: line.productStyleText || undefined,
              quantity: Number(line.quantity) || 0,
              measure: line.measure ?? undefined,
              length: line.length === "" || line.length === undefined ? undefined : Number(line.length),
              width: line.width === "" || line.width === undefined ? undefined : Number(line.width),
              dimensionUnit: line.dimensionUnit,
              unit: line.unit.trim() || "項",
              unitPriceCents: Math.round((Number(line.unitPrice) || 0) * 100),
              amountCents: line.manualAmountCents ?? Math.round(
                (Number(line.quantity) || 0) *
                  (Number(line.unitPrice) || 0) *
                  100,
              ),
              manualAmountCents: line.manualAmountCents,
              manualAmountReason: line.manualReason,
              autoCreateService: line.autoCreateService,
              commissionExcludedForSales: line.commissionExcludedForSales,
              showReasonOnInvoice: line.showReasonOnInvoice,
              notes: line.notes || undefined,
            })),
            reason: reason.trim(),
          }),
        },
      );
      nav(`/invoices/${updated.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "修改失敗，請再試一次。");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="muted">正在讀取發票…</p>;
  if (!invoice) return <p className="muted">{error || "找不到發票。"}</p>;

  return (
    <>
      <div className="page-head">
        <div>
          <button className="icon-button" onClick={() => nav(`/invoices/${id}`)} aria-label="返回發票">
            <ArrowLeft size={20} />
          </button>
          <p className="eyebrow">修改單 · Live API</p>
          <h1>{invoice.number}</h1>
        </div>
      </div>
      <form className="list-panel live-invoice-edit" onSubmit={save}>
        <section className="live-edit-section">
          <Field label="手寫單編號"><input value={handwrittenNumber} onChange={(e) => setHandwrittenNumber(e.target.value)} placeholder="例如：手寫單編號" /></Field>
          <div className="form-grid two">
            <Field label="開單日期" required><input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} required /></Field>
            <Field label="打單日期"><input value={hktDateValue(invoice.createdAt)} readOnly /></Field>
          </div>
          <div className="live-edit-section-head"><div><h2>銷售資料</h2><p>更新 Sales、主管、Team 及單種。</p></div><Badge>{isAdditional ? "後加單" : "正式單"}</Badge></div>
          <div className="form-grid three">
            <Field label="Sales">
              <select value={salesName} onChange={(e) => setSalesName(e.target.value)}>
                <option value="">請選擇 Sales</option>
                {salesName && !staffOptions.some((staff) => staff.role === "sales" && staff.name === salesName) && <option value={salesName}>{salesName}（現有）</option>}
                {staffOptions.filter((staff) => staff.role === "sales").map((staff) => <option key={staff.id} value={staff.name}>{staff.name}</option>)}
              </select>
            </Field>
            <Field label="Sales主管">
              <select value={supervisorName} onChange={(e) => { setSupervisorName(e.target.value); const selected = staffOptions.find((staff) => staff.name === e.target.value); if (selected?.team === "A" || selected?.team === "B" || selected?.team === "C") setTeam(selected.team); }}>
                <option value="">請選擇 Sales主管</option>
                {supervisorName && !staffOptions.some((staff) => ["supervisor", "head"].includes(staff.role) && staff.name === supervisorName) && <option value={supervisorName}>{supervisorName}（現有）</option>}
                {staffOptions.filter((staff) => ["supervisor", "head"].includes(staff.role)).map((staff) => <option key={staff.id} value={staff.name}>{staff.name}</option>)}
              </select>
            </Field>
            <Field label="Team"><select value={team} onChange={(e) => setTeam(e.target.value as "" | "A" | "B" | "C")}><option value="">未指定</option><option value="A">Team A</option><option value="B">Team B</option><option value="C">Team C</option></select></Field>
          </div>
          <div className="form-grid two">
            <Field label="單類"><label className="checkbox-label"><input type="checkbox" checked={isAdditional} onChange={(e) => setIsAdditional(e.target.checked)} /> 後加單</label></Field>
            <Field label="修改原因" required><select value={reason} onChange={(e) => setReason(e.target.value)} required><option value="">請選擇修改原因</option>{INVOICE_EDIT_REASONS.map((item) => <option key={item} value={item}>{item}</option>)}</select></Field>
          </div>
          <Field label="單種" required>
            <div className="live-category-options">{CATEGORY_OPTIONS.map(([value, label]) => <label key={value}><input type="checkbox" checked={categories.includes(value)} onChange={() => toggleCategory(value)} />{label}</label>)}</div>
          </Field>
          {categories.includes("grant-80k") && <div className="form-grid two"><Field label="8萬申請編號"><input value={grantApplicationNumber} onChange={(e) => setGrantApplicationNumber(e.target.value)} /></Field><Field label="批核金額"><input type="number" min="0" step="0.01" value={grantApprovedAmount} onChange={(e) => setGrantApprovedAmount(e.target.value)} /></Field></div>}
        </section>
        <section className="live-edit-section">
          <Field label="總價折扣（HKD，選填）"><input type="number" min="0" step="0.01" value={invoiceDiscount} onChange={(e) => setInvoiceDiscount(e.target.value)} placeholder="0.00" /></Field>
          <div className="discount-rate-preview"><span>實收比例</span><strong>{discountPercentLabel}</strong></div>
          {discountCommissionWarning && <p className="discount-rate-warning">折扣已達 5% 或以上，Sale 佣金會按實收價減少。</p>}
          <Field label="備註（選填）"><textarea rows={2} maxLength={1000} value={invoiceNote} onChange={(e) => setInvoiceNote(e.target.value)} placeholder="輸入會顯示在 Invoice 的備註" /></Field>
          <div className="live-edit-section-head"><div><h2>客戶資料</h2><p>客戶聯絡及工程地址。</p></div></div>
          <div className="form-grid two">
            <Field label="客戶姓名 1" required><input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} required /></Field>
            <Field label="聯絡電話 1" required><span className="customer-phone-group"><select aria-label="區號" defaultValue="+852" tabIndex={-1}><option value="+852">+852</option></select><input value={customer.phone} readOnly /></span></Field>
            <Field label="客戶姓名 2"><input value={customer.contactName} onChange={(e) => setCustomer({ ...customer, contactName: e.target.value })} placeholder="第二位聯絡人（選填）" /></Field>
            <Field label="聯絡電話 2"><span className="customer-phone-group"><select aria-label="區號 2" defaultValue="+852" tabIndex={-1}><option value="+852">+852</option></select><input type="tel" value={customer.contactPhone} onChange={(e) => setCustomer({ ...customer, contactPhone: e.target.value })} placeholder="聯絡人電話" /></span></Field>
            <Field label="地區"><input value={customer.district} onChange={(e) => setCustomer({ ...customer, district: e.target.value })} /></Field>
            <div className="field-span-2"><Field label="地址"><input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} /></Field></div>
          </div>
        </section>
        <section className="live-edit-section">
          <div className="live-edit-section-head"><div><h2>工程項目</h2><p>可逐項修改數量、單價；「改價」會改該項成交價。</p></div><Button type="button" onClick={() => setPickerOpen(true)}><Plus size={18} /> 新增項目</Button></div>
          <div className="table-scroll">
            <table className="invoice-list-table live-line-table">
              <thead><tr><th>名稱</th><th>數量</th><th>單位</th><th>尺寸</th><th>單價</th><th className="numeric">金額</th><th /></tr></thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.key}>
                    <td><input value={line.name} onChange={(e) => updateLine(line.key, { name: e.target.value })} required /></td>
                    <td><input type="number" min="0.01" step="0.01" value={line.quantity} onChange={(e) => updateLine(line.key, { quantity: e.target.value })} required /></td>
                    <td><input value={line.unit} onChange={(e) => updateLine(line.key, { unit: e.target.value })} required /></td>
                    <td>
                      {line.measure === "area" || line.measure === "length" ? (
                        <div className="edit-dimension-fields">
                          <input aria-label="長度" type="number" min="0" step="0.01" value={line.length ?? ""} onChange={(e) => updateLine(line.key, { length: e.target.value })} placeholder={line.measure === "area" ? "闊度" : "長度"} />
                          {line.measure === "area" && <><span>×</span><input aria-label="寬度" type="number" min="0" step="0.01" value={line.width ?? ""} onChange={(e) => updateLine(line.key, { width: e.target.value })} placeholder="高度" /></>}
                          <select aria-label="尺寸單位" value={line.dimensionUnit ?? "寸"} onChange={(e) => updateLine(line.key, { dimensionUnit: e.target.value as "呎" | "寸" })}><option value="呎">呎</option><option value="寸">寸</option></select>
                        </div>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td><input type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })} required /></td>
                    <td className="numeric">{money((line.manualAmountCents ?? Math.round((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) * 100)) / 100)}{["invoice_clerk", "admin"].includes(user?.role ?? "") && <Button type="button" variant="ghost" onClick={() => { const idx = lines.findIndex((item) => item.key === line.key); setManualLineIndex(idx); setManualLineValue(String((line.manualAmountCents ?? Math.round((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) * 100)) / 100)); setManualLineReasonType(line.manualReason && !MANUAL_PRICE_REASONS.includes(line.manualReason as never) ? "其他" : (line.manualReason ?? "")); setManualLineReasonOther(line.manualReason && !MANUAL_PRICE_REASONS.includes(line.manualReason as never) ? line.manualReason : ""); setManualShowReason(Boolean(line.showReasonOnInvoice)); }}>改價</Button>}</td>
                    <td><button type="button" className="icon-button" aria-label="移除項目" onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}><Trash2 size={18} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="live-edit-total">修改後總額：<strong>{money(totalCents / 100)}</strong></div>
        </section>
        {manualLineIndex !== null && lines[manualLineIndex] && (
          <Dialog title="夾硬改價（單項）" onClose={() => { setManualLineIndex(null); if (!manualLineReason) { setManualLineValue(""); setManualLineReasonType(""); setManualLineReasonOther(""); } }}>
            <p className="dialog-intro">{lines[manualLineIndex].name}</p>
            <div className="form-grid two">
              <Field label="成交價" required><input aria-label="項目成交價" type="number" min="0" step="0.01" value={manualLineValue} onChange={(e) => { const next = e.target.value; setManualLineValue(next); if (Number(next) !== 0 && manualLineReasonType === "免費") setManualLineReasonType(""); }} /></Field>
              <Field label="調整"><input readOnly value={manualLineValue ? money(Number(manualLineValue) - (Number(lines[manualLineIndex].quantity) || 0) * (Number(lines[manualLineIndex].unitPrice) || 0)) : "—"} /></Field>
            </div>
            <Field label="原因" required>
              <select aria-label="項目改價原因" value={manualLineReasonType} onChange={(e) => setManualLineReasonType(e.target.value)}>
                <option value="">請選擇原因</option>
                {MANUAL_PRICE_REASONS.filter((reason) => reason !== "免費" || Number(manualLineValue) === 0).map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </Field>
            {manualLineReasonType === "其他" && <Field label="其他原因" required><input aria-label="其他項目改價原因" value={manualLineReasonOther} onChange={(e) => setManualLineReasonOther(e.target.value)} /></Field>}
            {manualLineReasonType === "其他" && <label className="switch-row"><span>顯示於單據</span><input type="checkbox" role="switch" checked={manualShowReason} onChange={(e) => setManualShowReason(e.target.checked)} /><span className="switch-track" /></label>}
            <div className="dialog-actions">
              <Button type="button" onClick={() => { updateLine(lines[manualLineIndex].key, { manualAmountCents: undefined, manualReason: undefined }); setManualLineIndex(null); }}>取消改價</Button>
              <Button type="button" variant="primary" disabled={!manualLineValue || Number(manualLineValue) < 0 || !manualLineReason || (Number(manualLineValue) === 0 ? manualLineReasonType !== "免費" : manualLineReasonType === "免費" || manualLineReason.length < 3)} onClick={() => { updateLine(lines[manualLineIndex].key, { manualAmountCents: Math.round(Number(manualLineValue) * 100), manualReason: manualLineReason, showReasonOnInvoice: manualLineReasonType === "其他" ? manualShowReason : false }); setManualLineIndex(null); }}>確認成交價</Button>
            </div>
          </Dialog>
        )}
        {pickerOpen && (
          <Dialog wide title="新增工程項目" onClose={() => setPickerOpen(false)}>
            <div className="service-free-inline">
              <div className="service-free-inline-head"><strong>天書搵唔到？直接輸入</strong><small>工程描述及成交價，天書只作參考。</small></div>
              <div className="service-free-form-grid">
                <Field label="工程描述" required><input value={freeForm.name} onChange={(e) => setFreeForm({ ...freeForm, name: e.target.value })} placeholder="例如：廚房加造吊櫃連石英石" /></Field>
                <Field label="數量" required><input type="number" min="0.01" step="0.01" value={freeForm.quantity} onChange={(e) => setFreeForm({ ...freeForm, quantity: e.target.value })} /></Field>
                <Field label="單位" required><input value={freeForm.unit} onChange={(e) => setFreeForm({ ...freeForm, unit: e.target.value })} placeholder="項 / 呎" /></Field>
                <Field label="成交價（整項總額）" required><input type="number" min="0.01" step="0.01" value={freeForm.price} onChange={(e) => setFreeForm({ ...freeForm, price: e.target.value })} placeholder="0.00" /></Field>
                <div className="free-note-field"><Field label="備註（選填）"><input value={freeForm.notes} onChange={(e) => setFreeForm({ ...freeForm, notes: e.target.value })} placeholder="例如：包送貨、清泥頭" /></Field></div>
              </div>
              <div className="service-free-inline-action"><Button type="button" variant="primary" disabled={!freeForm.name.trim() || Number(freeForm.price) <= 0 || Number(freeForm.quantity) <= 0} onClick={addFreeLine}>加入自訂項目</Button></div>
            </div>
            <input aria-label="搜尋工程名稱" value={serviceSearch} onChange={(e) => setServiceSearch(e.target.value)} placeholder="搜尋工程名稱" />
            <div className="category-chips service-picker-chips">
              {serviceCategories.map((category) => <button type="button" key={category} className={serviceCategory === category ? "selected" : ""} onClick={() => setServiceCategory(category)}>{category}</button>)}
            </div>
            <div className="service-options">
              {filteredServices.map((service) => <button type="button" key={service.id} className="service-option" onClick={() => addService(service)}>
                <span className="service-option-main"><strong>{service.name}</strong><small>{service.category} · {service.metadata?.details || service.metadata?.notes || ""}</small></span>
                <span className="numeric">{money(service.priceCents / 100)}<small>／{service.unit}</small></span>
              </button>)}
              {filteredServices.length === 0 && <p className="muted">找不到工程項目。</p>}
            </div>
          </Dialog>
        )}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="live-edit-actions">
          <Button type="button" onClick={() => nav(`/invoices/${id}`)}>取消</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? "儲存中…" : "儲存修改"}</Button>
        </div>
      </form>
    </>
  );
}

import React, { useEffect, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth";
import { apiRequest, apiUpload, ApiError, type InvoiceDetailData } from "../api/client";
import { Button, Field, PageHead, Section } from "../components/ui";
import { money } from "../domain/types";

const BANK_ACCOUNTS = {
  bank: ["中國銀行 012 866 2028 1718", "匯豐銀行 004 521 363952 838"],
  fps: ["中國銀行 130341225", "匯豐銀行 130739378"],
} as const;

function accountOptions(method: string) {
  if (method === "na") return [];
  return method === "fps" ? BANK_ACCOUNTS.fps : BANK_ACCOUNTS.bank;
}

function todayLocal() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const STEPS = ["發票資料", "工程項目", "確認發票", "出工程單"];

export function LiveInvoiceStep4() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [releaseNow, setReleaseNow] = useState<"yes" | "no">("yes");
  const [department, setDepartment] = useState<"engineering" | "group_buy">("engineering");
  const [withPayment, setWithPayment] = useState(false);
  const [paymentStage, setPaymentStage] = useState(1);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayLocal);
  const [paymentMethod, setPaymentMethod] = useState("fps");
  const [paymentAccount, setPaymentAccount] = useState<string>(BANK_ACCOUNTS.fps[0]);
  const [paymentCustody, setPaymentCustody] = useState<"company" | "sales">("company");
  const [paymentConfirm, setPaymentConfirm] = useState(false);
  const [proofFileId, setProofFileId] = useState("");
  const [proofName, setProofName] = useState("");
  const [proofUploading, setProofUploading] = useState(false);
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken)
      .then((data) => {
        if (cancelled) return;
        setInvoice(data);
        const stages = data.paymentStatus?.installments ?? [];
        const next = stages.find((stage) => stage.receivedCents + stage.pendingCents < stage.amountCents) ?? stages[0];
        if (next) {
          setPaymentStage(next.installment);
          setPaymentAmount(String(Math.max(0, next.amountCents - next.receivedCents - next.pendingCents) / 100));
        }
        if (data.categories.length === 1 && data.categories[0] === "group-buy") setDepartment("group_buy");
      })
      .catch((e) => { if (!cancelled) setLoadError(e instanceof ApiError ? e.message : "未能讀取發票。"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accessToken, id]);

  const activeStage = invoice?.paymentStatus?.installments.find((stage) => stage.installment === paymentStage);
  const totalOccupiedCents = (invoice?.paymentStatus?.installments ?? []).reduce((sum, stage) => sum + stage.receivedCents + stage.pendingCents, 0);
  const totalRemainingCents = Math.max(0, (invoice?.totalCents ?? 0) - totalOccupiedCents);
  const paymentAmountCents = Math.round((Number(paymentAmount) || 0) * 100);
  const paymentOverTotal = paymentAmountCents > totalRemainingCents;

  function selectStage(value: number) {
    setPaymentStage(value);
    const stage = invoice?.paymentStatus?.installments.find((row) => row.installment === value);
    if (stage) setPaymentAmount(String(Math.max(0, stage.amountCents - stage.receivedCents - stage.pendingCents) / 100));
  }

  async function uploadProof(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !accessToken) return;
    setProofUploading(true);
    setError("");
    try {
      const data = new FormData();
      data.append("file", file);
      const uploaded = await apiUpload<{ id: string; filename: string }>(`/invoices/${id}/proofs`, accessToken, data);
      setProofFileId(uploaded.id);
      setProofName(uploaded.filename);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "入數單上載失敗。");
    } finally {
      setProofUploading(false);
      event.target.value = "";
    }
  }

  async function submit() {
    if (!invoice || !accessToken) return;
    setSaving(true);
    setError("");
    try {
      if (!invoice.workOrder && releaseNow === "yes") {
        await apiRequest(`/invoices/${id}/release`, accessToken, {
          method: "POST",
          body: JSON.stringify({ department }),
        });
      }
      if (withPayment) {
        if (paymentAmountCents <= 0 || paymentOverTotal) throw new Error("付款金額不正確。");
        await apiRequest(`/invoices/${id}/payments`, accessToken, {
          method: "POST",
          headers: { "Idempotency-Key": crypto.randomUUID() },
          body: JSON.stringify({
            installment: paymentStage,
            amountCents: paymentAmountCents,
            method: paymentMethod,
            paymentAccount: paymentAccount || undefined,
            custody: paymentCustody,
            cleared: paymentConfirm,
            paidAt: paymentDate,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
            proofFileId: proofFileId || undefined,
            confirm: paymentConfirm,
          }),
        });
      }
      nav(`/invoices/${id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "未能完成出工程單。");
    } finally {
      setSaving(false);
    }
  }

  if (loadError) return <p className="form-error">{loadError}</p>;
  if (loading || !invoice) return <p className="muted">正在讀取發票…</p>;
  const hasOrder = Boolean(invoice.workOrder);
  const closed = ["voided", "refunded", "partially_refunded", "completed"].includes(invoice.status);
  const canPay = Boolean(invoice.paymentStatus);
  const validatedPreviewCents = withPayment && paymentConfirm ? paymentAmountCents : 0;
  const displayedValidPaidCents = Math.min(invoice.totalCents, invoice.validPaidCents + validatedPreviewCents);

  return (
    <div className="step4-page">
      <PageHead title="出工程單" actions={<Button onClick={() => nav(`/invoices/${id}`)}><ArrowLeft size={18} /> 返回發票</Button>} />
      <div className="quote-wizard-progress direct">
        {STEPS.map((label, index) => {
          const step = index + 1;
          return <div key={label} className={`quote-wizard-step ${step < 4 ? "done" : "active"}`}><span>{step < 4 ? <Check size={26} /> : step}</span><strong>{label}</strong></div>;
        })}
      </div>
      <Section title="發票資料">
        <div className="step4-summary">
          <div><span>Invoice</span><strong>{invoice.number}</strong></div>
          <div><span>客戶</span><strong>{invoice.customer.name}</strong></div>
          <div><span>成交總額</span><strong>{money(invoice.totalCents / 100)}</strong></div>
          <div><span>已核有效收款{validatedPreviewCents > 0 ? "（連同今次）" : ""}</span><strong>{money(displayedValidPaidCents / 100)}</strong></div>
        </div>
      </Section>
      {hasOrder ? (
        <Section title="出工程單">
          <p>此發票已出工程單：<strong>{invoice.workOrder?.number}</strong></p>
          <Button onClick={() => nav(`/invoices/${id}`)}>返回發票</Button>
        </Section>
      ) : closed ? (
        <Section title="出工程單"><p className="form-error">此發票已關閉，不可出工程單。</p></Section>
      ) : (
        <>
          <Section title="4. 出工程單">
            <Field label="是否即時出工程單？" required>
              <select value={releaseNow} onChange={(e) => setReleaseNow(e.target.value as "yes" | "no")}>
                <option value="yes">即時出工程單</option>
                <option value="no">暫時不出工程單</option>
              </select>
            </Field>
            {releaseNow === "yes" ? (
              <div className="field">
                <span className="field-label">發去工程部或是團購部<span aria-hidden="true" className="required">＊</span></span>
                <div className="step4-radio-row" style={{ display: "flex", flexWrap: "wrap", gap: "18px 28px", padding: "8px 0" }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, width: "auto", whiteSpace: "nowrap", fontSize: 16 }}><input style={{ width: "auto", minWidth: 0, minHeight: 0, height: 18, padding: 0, margin: 0, flex: "0 0 auto", accentColor: "var(--blue)" }} type="radio" name="step4-department" checked={department === "engineering"} onChange={() => setDepartment("engineering")} /> <span>工程部</span></label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, width: "auto", whiteSpace: "nowrap", fontSize: 16 }}><input style={{ width: "auto", minWidth: 0, minHeight: 0, height: 18, padding: 0, margin: 0, flex: "0 0 auto", accentColor: "var(--blue)" }} type="radio" name="step4-department" checked={department === "group_buy"} onChange={() => setDepartment("group_buy")} /> <span>團購部</span></label>
                </div>
              </div>
            ) : (
              <p className="muted">之後可以在 Invoice 頁按「出工程單」再安排，不受收款金額限制。</p>
            )}
          </Section>
          {canPay && (
            <Section title="上載入數單（可選）">
              <label className="checkbox-label">
                <input type="checkbox" checked={withPayment} onChange={(e) => setWithPayment(e.target.checked)} /> 同時上載入數單／登記收款
              </label>
              {withPayment && (
                <div className="form-grid two">
                  <Field label="期數" required>
                    <select value={paymentStage} onChange={(e) => selectStage(Number(e.target.value))}>
                      {(invoice.paymentStatus?.installments ?? []).map((stage) => <option key={stage.installment} value={stage.installment}>{stage.label}（尚欠 {money(Math.max(0, stage.amountCents - stage.receivedCents - stage.pendingCents) / 100)}）</option>)}
                    </select>
                  </Field>
                  <Field label="付款金額" required>
                    <input type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} required />
                  </Field>
                  <Field label="付款日期" required><input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required /></Field>
                  <Field label="入數方式" required>
                    <select value={paymentMethod} onChange={(e) => { const next = e.target.value; setPaymentMethod(next); setPaymentAccount(accountOptions(next)[0] ?? ""); }}>
                      <option value="fps">FPS</option><option value="transfer">銀行轉賬</option><option value="cash">現金</option><option value="cheque">支票</option><option value="na">N/A</option>
                    </select>
                  </Field>
                  <Field label="入數戶口" required>
                    <select value={paymentAccount} onChange={(e) => setPaymentAccount(e.target.value)} disabled={accountOptions(paymentMethod).length === 0}>
                      {accountOptions(paymentMethod).length === 0 ? <option value="">N/A</option> : accountOptions(paymentMethod).map((account) => <option key={account} value={account}>{account}</option>)}
                    </select>
                  </Field>
                  <Field label="收款位置">
                    <select value={paymentCustody} onChange={(e) => setPaymentCustody(e.target.value as "company" | "sales")}><option value="company">公司戶口／公司</option><option value="sales">Sales 保管</option></select>
                  </Field>
                  <Field label="參考資料"><input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
                  <Field label="備註"><input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
                  <Field label="上載入數單">
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={proofUploading} onChange={uploadProof} />
                    {proofUploading ? <small>上載中…</small> : proofName ? <small>已上載：{proofName}</small> : null}
                  </Field>
                </div>
              )}
              {withPayment && (
                <label className="checkbox-label">
                  <input type="checkbox" checked={paymentConfirm} onChange={(e) => setPaymentConfirm(e.target.checked)} /> 我已核對，款項已到帳（有效收款）
                </label>
              )}
              {withPayment && paymentOverTotal && <p className="form-error">已超過發票尚可收金額。</p>}
            </Section>
          )}
          {error && <p className="form-error">{error}</p>}
          <div className="step4-actions">
            <Button onClick={() => nav(`/invoices/${id}`)}>稍後再決定</Button>
            <Button variant="primary" onClick={submit} disabled={saving || (withPayment && (paymentAmountCents <= 0 || paymentOverTotal || proofUploading))}>{saving ? "處理中…" : "完成"}</Button>
          </div>
        </>
      )}
    </div>
  );
}

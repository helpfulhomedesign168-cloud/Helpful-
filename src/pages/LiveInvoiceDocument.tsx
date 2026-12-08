import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, ApiError, type InvoiceDetailData } from "../api/client";
import { Button, Empty } from "../components/ui";
import { money } from "../domain/types";

function displayQuantity(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : value;
}

function displayDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return year ? `${day} / ${month} / ${year}` : "—";
}

export function LiveInvoiceDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken)
      .then(setInvoice)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取發票。"));
  }, [accessToken, id]);

  if (error) return <Empty title="未能讀取發票" description={error} />;
  if (!invoice) return <p className="muted">正在讀取發票…</p>;

  return (
    <div className="document-page quotation-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(-1)}><ArrowLeft size={20} /> 返回</Button>
        <span>Invoice預覽</span>
        <Button variant="primary" onClick={() => window.print()}><Printer size={20} /> 列印／另存PDF</Button>
      </div>
      <article className="document-sheet quotation-sheet invoice-sheet invoice-print-large">
        <header className="quotation-head">
          <div className="quotation-brand"><img src="/company-logo.png" alt="好幫手家居裝修設計有限公司" /></div>
          <div className="quotation-contact">
            <span>九龍荔枝角長義街 2-4 號新昌工業大廈 2 樓 202A 室</span>
            <span>info@helpfulhomedesign.com.hk</span>
            <span>+852 6600 2878 · +852 3615 0180 · 3615 0198</span>
          </div>
        </header>
        <div className="quotation-title"><h1>INVOICE</h1><span>發票</span></div>
        <div className="quotation-meta-line">
          <div>No. <strong className="document-number">{invoice.number}</strong></div>
          <div>日期：<strong>{displayDate(invoice.createdAt)}</strong></div>
        </div>
        <div className="quotation-customer-lines">
          <div><span>客戶姓名：</span><strong>{invoice.customer.name}</strong><span className="quotation-phone-label">聯絡電話：</span><strong>{invoice.customer.phone}</strong></div>
          <div><span>客戶地址：</span><strong>{invoice.customer.address || invoice.customer.district || "—"}</strong></div>
        </div>
        <table className="document-table">
          <thead><tr><th>#</th><th>工程項目</th><th>數量</th><th className="numeric">價錢</th><th className="numeric">金額</th></tr></thead>
          <tbody>
            {invoice.lines.map((line, index) => (
              <tr key={line.id}>
                <td>{index + 1}</td>
                <td><strong>{line.name}</strong>{line.position && <small>{line.position}</small>}{line.notes && <small className="document-line-notes">{line.notes}</small>}{line.showReasonOnInvoice && line.priceAdjustmentReason && <small className="document-line-notes">備註：{line.priceAdjustmentReason}</small>}{line.productStyleText && <small>{line.productStyleText}</small>}</td>
                <td>{displayQuantity(line.quantity)} {line.unit}</td>
                <td className="numeric">{money((Number(line.quantity) > 0 ? line.amountCents / Number(line.quantity) : line.unitPriceCents) / 100)}</td>
                <td className="numeric">{money(line.amountCents / 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="document-totals">
          {(invoice.discountCents ?? 0) > 0 && <div><span>總折扣</span><strong>−{money((invoice.discountCents ?? 0) / 100)}</strong></div>}
          <div className="total"><span>總額</span><strong>{money(invoice.totalCents / 100)}</strong></div>
          <div><span>已核收款</span><strong>{money(invoice.validPaidCents / 100)}</strong></div>
          {invoice.paymentStatus?.installments?.map((stage) => (
            <div key={stage.installment}>
              <span>第{stage.installment}期 · {stage.label} {stage.percentage}%</span>
              <strong>{money(stage.amountCents / 100)}</strong>
            </div>
          ))}
        </div>
        <div className="quotation-bank">
          <div><span>客戶入帳戶口</span><strong>HELPFUL HOME DESIGN LIMITED</strong></div>
          <div><span>富邦銀行</span><strong>128 865 02105259</strong></div>
        </div>
        <div className="document-terms">
          <h3>付款及收款資料</h3>
          <p>此 Invoice 按已確認的報價版本發出；收款計劃及期款以開單員確認的付款安排為準。</p>
          <p>此工程單經客戶確認簽署後正式生效，表示客戶同意清楚明白報價單所有維修項目內容不能減少。如客戶要求取消工程，所付之訂金將不獲退還。如需更改工程日期，請於工程前兩星期通知，否則公司將有機會收取客人港幣 $1,500 行政費用。</p>
          <p>本報價單不等同收據；收款後將另行發出收據。</p>
        </div>
        {invoice.categories.includes("grant-80k") && (
          <div className="document-terms">
            <h3>8萬資助資料</h3>
            <p>申請編號：{invoice.grantApplicationNumber || "待政府批核"}</p>
            <p>批核金額：{invoice.grantApprovedAmountCents ? money(invoice.grantApprovedAmountCents / 100) : "—"}</p>
          </div>
        )}
        <div className="document-sign">
          <div>公司蓋印：____________________</div>
          <div>客人簽名：____________________</div>
          <div>日期：____________________</div>
        </div>
        <footer className="quotation-footer">
          <span>好幫手家居裝修設計有限公司</span>
          <span>Invoice · {invoice.number}</span>
        </footer>
      </article>
    </div>
  );
}

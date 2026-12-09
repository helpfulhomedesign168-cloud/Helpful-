import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { useAuth } from "../auth";
import { apiRequest, ApiError, type InvoiceDetailData } from "../api/client";
import { Button, Empty } from "../components/ui";
import { exportLiveInvoiceExcel } from "../exportLiveInvoiceExcel";
import {
  invoiceAmounts,
  invoiceDate,
  invoiceLineDescription,
  invoiceQuantity,
  invoiceUnitPrice,
  splitInvoicePages,
} from "../invoiceLayout";

function money(value: number) {
  return new Intl.NumberFormat("zh-HK", { style: "currency", currency: "HKD", minimumFractionDigits: 2 }).format(value);
}

function InvoicePage({ invoice, lines, index, total }: { invoice: InvoiceDetailData; lines: InvoiceDetailData["lines"]; index: number; total: number }) {
  const first = index === 0;
  const last = index === total - 1;
  const startNumber = first ? 1 : 8 + (index - 1) * 10;
  const amounts = invoiceAmounts(invoice);
  const paymentRows: Array<[string, number]> = [
    [`來訂（${amounts.plan[0].label} ${amounts.plan[0].percentage}%）`, amounts.plan[0].amountCents],
  ];
  if (amounts.plan.length === 2) {
    paymentRows.push([`餘數（${amounts.plan[1].label} ${amounts.plan[1].percentage}%）`, amounts.balanceCents]);
  } else {
    amounts.plan.slice(1).forEach((item, planIndex, plan) => {
      const isLast = planIndex === plan.length - 1;
      paymentRows.push([isLast ? `餘數（${item.label} ${item.percentage}%）` : `${item.label} ${item.percentage}%`, isLast ? amounts.balanceCents : item.amountCents]);
    });
  }

  return (
    <article className="excel-invoice-page">
      {first ? (
        <>
          <header className="excel-invoice-header">
            <img className="excel-invoice-logo" src="/company-logo.png" alt="好幫手家居裝修設計有限公司" />
            <div className="excel-invoice-no">
              <strong>{invoice.number}</strong>
              <span>日期 : <b>{invoiceDate(invoice.createdAt)}</b></span>
            </div>
          </header>
          <div className="excel-company-line">九龍荔枝角長義街 2-4 號新昌工業大廈 2 樓 202A 室<br />info@helpfulhomedesign.com.hk　|　+852 6600 2878　|　+852 3615 0180</div>
          <h1 className="excel-invoice-title">工程 Invoice / INVOICE</h1>
          <div className="excel-customer">
            <div><span>客戶姓名</span><strong>{invoice.customer.name}</strong></div>
            <div><span>客戶電話</span><strong>{invoice.customer.phone}</strong></div>
            <div className="wide"><span>客戶地址</span><strong>{invoice.customer.address || invoice.customer.district || "—"}</strong></div>
          </div>
          <table className="excel-invoice-table">
            <thead><tr><th>#</th><th>工程項目</th><th>數量</th><th>價錢</th><th>金額</th></tr></thead>
            <tbody>
              {lines.map((line, lineIndex) => (
                <tr key={line.id}>
                  <td>{startNumber + lineIndex}</td>
                  <td>{invoiceLineDescription(line)}</td>
                  <td>{invoiceQuantity(line)}</td>
                  <td className="numeric">{money(invoiceUnitPrice(line) / 100)}</td>
                  <td className="numeric">{money(line.amountCents / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <table className="excel-invoice-table excel-continuation-table">
          <tbody>
            {lines.map((line, lineIndex) => (
              <tr key={line.id}>
                <td>{startNumber + lineIndex}</td>
                <td>{invoiceLineDescription(line)}</td>
                <td>{invoiceQuantity(line)}</td>
                <td className="numeric">{money(invoiceUnitPrice(line) / 100)}</td>
                <td className="numeric">{money(line.amountCents / 100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {last ? (
        <div className="excel-bottom">
          <div className="excel-bottom-left">
            <p className="excel-note">備註：工程項目以現場實際情況及雙方確認圖紙為準。</p>
            <div className="excel-bank">
              <strong>客戶入賬戶口：HELPFUL HOME DESIGN LIMITED</strong>
              <span>中國銀行：012 866 2028 1718　轉數快(FPS)：130341225</span>
              <span>匯豐銀行：004 521 363952 838　轉數快(FPS)：130739378</span>
            </div>
            <p className="excel-terms">此工程單經客戶確認簽署後正式生效，表示客戶同意清楚明白價單所有維修項目內容不能減少。如客戶要求取消工程，所付之訂金將不獲退還。如需更改工程日期，請於工程前兩星期通知，否則公司將有機會收取客人港幣 $1,500 行政費用。完成工程後客戶須於 7 日內付清餘數。</p>
            <p className="excel-seal-line">公司蓋印：</p>
          </div>
          <div className="excel-summary">
            <div><span>工程小計</span><strong>{money(amounts.subtotalCents / 100)}</strong></div>
            <div><span>折扣／調整</span><strong>{money(amounts.adjustmentCents / 100)}</strong></div>
            <div className="total"><span>成交總額</span><strong>{money(amounts.totalCents / 100)}</strong></div>
            {paymentRows.map(([label, value]) => <div key={label}><span>{label}</span><strong>{money(value / 100)}</strong></div>)}
          </div>
          <img className="excel-invoice-stamp" src="/company-stamp.png" alt="公司印章" />
        </div>
      ) : (
        <div className="excel-continue">
          <span>備註：尚有工程項目，請參閱下一頁。</span>
          <strong>續下頁</strong>
        </div>
      )}
      {first && !last && (
        <div className="excel-first-footer">
          <div>
            <div className="excel-bank">
              <strong>客戶入賬戶口：HELPFUL HOME DESIGN LIMITED</strong>
              <span>中國銀行：012 866 2028 1718　轉數快(FPS)：130341225</span>
              <span>匯豐銀行：004 521 363952 838　轉數快(FPS)：130739378</span>
            </div>
            <p className="excel-terms">此工程單經客戶確認簽署後正式生效，表示客戶同意清楚明白價單所有維修項目內容不能減少。如客戶要求取消工程，所付之訂金將不獲退還。如需更改工程日期，請於工程前兩星期通知，否則公司將有機會收取客人港幣 $1,500 行政費用。完成工程後客戶須於 7 日內付清餘數。</p>
          </div>
          <img className="excel-invoice-stamp" src="/company-stamp.png" alt="公司印章" />
        </div>
      )}
      {first && !last && <div className="excel-page-footer">工程 Invoice · {invoice.number}</div>}
    </article>
  );
}

export function LiveInvoiceDocument() {
  const { id = "" } = useParams();
  const { accessToken } = useAuth();
  const nav = useNavigate();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  React.useEffect(() => {
    apiRequest<InvoiceDetailData>(`/invoices/${id}`, accessToken)
      .then(setInvoice)
      .catch((e) => setError(e instanceof ApiError ? e.message : "未能讀取發票。"));
  }, [accessToken, id]);

  if (error) return <Empty title="未能讀取發票" description={error} />;
  if (!invoice) return <p className="muted">正在讀取發票…</p>;
  const pages = splitInvoicePages(invoice.lines);
  return (
    <div className="document-page quotation-page invoice-excel-page">
      <div className="document-toolbar">
        <Button onClick={() => nav(-1)}><ArrowLeft size={20} /> 返回</Button>
        <span>Invoice 預覽</span>
        <div className="invoice-document-actions">
          <Button disabled={exporting} onClick={async () => { setExporting(true); try { await exportLiveInvoiceExcel(invoice); } finally { setExporting(false); } }}>
            <Download size={18} /> {exporting ? "匯出中…" : "匯出 Excel"}
          </Button>
          <Button variant="primary" onClick={() => window.print()}><Printer size={20} /> 列印／另存 PDF</Button>
        </div>
      </div>
      {pages.map((lines, index) => <InvoicePage key={index} invoice={invoice} lines={lines} index={index} total={pages.length} />)}
    </div>
  );
}
